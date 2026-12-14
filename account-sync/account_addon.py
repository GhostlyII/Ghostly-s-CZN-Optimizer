"""Local account snapshots, adapted from hub-czn and Ikkoru Vribbels (MIT).

Copyright (c) 2025 Vorbroker; Copyright (c) 2026 Ikkoru.
See THIRD_PARTY_LICENSES.txt. No requests, authentication tokens or raw frames are saved.
"""
import copy
import asyncio
import gzip
import json
import re
import os
import time
import zlib
from pathlib import Path

MAX_FRAME = 32 * 1024 * 1024





class AccountState:
    def __init__(self, output, region):
        self.output = Path(output)
        self.region = region
        self.account = None
        self.pieces = {}
        self.characters = {}
        # 5.0.133: Save Data (relics per save) and which saves sit in each character's slots.
        self.savedata = {}
        self.savedata_slots = {}
        self.have_savedata = False
        # True once a full list (the login data, next to the fragments) has been read: only then may the app drop saves it lacks.
        self.savedata_complete = False
        self.have_inventory = False
        self.have_roster = False
        self.blocked = False
        self.revision = 0

    def fail(self, message):
        self.blocked = True
        self.write_status(message)

    def write_status(self, error=None):
        self.output.mkdir(parents=True, exist_ok=True)
        payload = dict(account=self.account, region=self.region, pieces=len(self.pieces),
                       characters=len(self.characters), complete=self.complete,
                       revision=self.revision, error=error)
        self.atomic('status.json', payload)

    @property
    def complete(self):
        return bool(self.account and self.have_inventory and self.have_roster and not self.blocked)

    def atomic(self, name, payload):
        target = self.output / name
        tmp = target.with_suffix('.tmp')
        tmp.write_text(json.dumps(payload, ensure_ascii=False), encoding='utf-8')
        # Windows readers can briefly hold the previous snapshot open.
        for attempt in range(20):
            try:
                os.replace(tmp, target)
                return
            except PermissionError:
                if attempt == 19:
                    raise
                time.sleep(0.05)

    def consume(self, payload):
        rows = payload if isinstance(payload, list) else [payload]
        if self.blocked:
            return
        # Check every identity BEFORE applying any frame in this batch.
        identities = {str(row['user']['id']) for row in rows if isinstance(row, dict)
                      and row.get('res') == 'ok' and isinstance(row.get('user'), dict)
                      and row['user'].get('id') is not None}
        if len(identities) > 1 or (self.account and identities and identities != {self.account}):
            return self.fail('Different accounts detected. Stop sync and start a new session for one account.')
        if identities:
            self.account = next(iter(identities))
        changed = False
        for row in rows:
            if not isinstance(row, dict) or row.get('res') != 'ok':
                continue
            if isinstance(row.get('piece_items'), list):
                for piece in row['piece_items']:
                    if isinstance(piece, dict) and piece.get('id') is not None:
                        self.pieces[str(piece['id'])] = copy.deepcopy(piece)
                self.have_inventory = True
                changed = True
            # These lists may be partial updates. Never erase cached entries by omission.
            incoming = row.get('characters')
            if isinstance(incoming, list):
                for character in incoming:
                    self.merge_character(character)
                self.have_roster = True
                changed = True
            for field in ('character', 'char'):
                if isinstance(row.get(field), dict):
                    self.merge_character(row[field])
                    changed = True
            for field in ('piece', 'equippedPiece'):
                piece = row.get(field)
                if isinstance(piece, dict) and piece.get('id') is not None:
                    self.pieces[str(piece['id'])] = copy.deepcopy(piece)
                    changed = True
            saves = row.get('savedata')
            if isinstance(saves, list):
                # The login data carries every save next to the full fragment list: it replaces the saves, so one deleted in the
                # game goes. A list without the fragments may be partial and is merged.
                if isinstance(row.get('piece_items'), list):
                    self.savedata = {}
                    self.savedata_complete = True
                for save in saves:
                    self.merge_savedata(save)
                self.have_savedata = True
                changed = True
            slots = row.get('savedata_slot_entities')
            if isinstance(slots, dict):
                for char_id, entries in slots.items():
                    if isinstance(entries, dict):
                        kept = {str(k): str(v.get('savedata_id')) for k, v in entries.items()
                                if isinstance(v, dict) and v.get('savedata_id') not in (None, '', '-1', -1)}
                        self.savedata_slots[str(char_id)] = kept
                changed = True
        if changed:
            self.revision += 1
        self.write_status()
        if self.complete:
            # Only fields consumed by the optimizer. No login/user credentials.
            snapshot = dict(capture_time=time.strftime('%Y-%m-%dT%H:%M:%S'),
                detected_region=self.region, account_sync=dict(account=self.account, region=self.region,
                revision=self.revision, complete=True), inventory=dict(piece_items=list(self.pieces.values())),
                characters=dict(characters=list(self.characters.values())))
            if self.have_savedata:
                snapshot['savedata'] = dict(saves=list(self.savedata.values()), slots=self.savedata_slots, complete=self.savedata_complete)
            self.atomic('snapshot.json', snapshot)


    def merge_savedata(self, save):
        """Keeps only what the stat goals need: the character, the relics (id + star), score, favourite mark, lock and name."""
        if not isinstance(save, dict) or save.get('id') is None or save.get('char_res_id') is None:
            return
        relics = [dict(res_id=str(e['res_id']), star_grade=e.get('star_grade'))
                  for e in (save.get('equip_datas') or []) if isinstance(e, dict) and e.get('res_id')]
        self.savedata[str(save['id'])] = dict(id=str(save['id']), char_res_id=save['char_res_id'],
            name=save.get('name') if isinstance(save.get('name'), str) else '', point=save.get('point'),
            bookmark_slot=save.get('bookmark_slot'), lock=bool(save.get('lock')), equip_datas=relics)

    def merge_character(self, entry):
        if not isinstance(entry, dict):
            return
        if 'id' in entry:
            key = ('partner', str(entry['id']))
        elif entry.get('res_id') is not None:
            key = ('character', str(entry['res_id']))
        else:
            return
        self.characters[key] = copy.deepcopy(entry)


class AccountAddon:
    def __init__(self, config):
        self.config = config
        self.state = AccountState(config['output'], config['region'])
        self.state.write_status()

    def running(self):
        asyncio.create_task(self.wait_for_stop())

    async def wait_for_stop(self):
        from mitmproxy import ctx
        flag = Path(__file__).with_name('stop.flag')
        while not flag.exists():
            await asyncio.sleep(0.15)
        ctx.master.shutdown()

    def server_connect(self, data):
        # Retain hostname verification/SNI while resolving the upstream before hosts redirection.
        data.server.address = (self.config['upstream'], self.config.get('port', 13701))
        data.server.sni = self.config['host']

    def websocket_message(self, flow):
        message = flow.websocket.messages[-1]
        if message.from_client:
            return
        try:
            raw = message.content
            if len(raw) > MAX_FRAME:
                return self.state.fail('Account message exceeded the supported size. No snapshot imported.')
            if not message.is_text:
                if raw.startswith(b'\x28\xb5\x2f\xfd'):
                    import zstandard
                    dictionary = Path(__file__).with_name('zstd_dictionary.bin')
                    d = zstandard.ZstdCompressionDict(dictionary.read_bytes())
                    raw = zstandard.ZstdDecompressor(dict_data=d).decompress(raw, max_output_size=MAX_FRAME)
                elif raw.startswith(b'\x1f\x8b'):
                    raw = zlib.decompressobj(16 + zlib.MAX_WBITS).decompress(raw, MAX_FRAME + 1)
                else:
                    try:
                        raw = zlib.decompressobj().decompress(raw, MAX_FRAME + 1)
                    except zlib.error:
                        pass
            if len(raw) > MAX_FRAME:
                return self.state.fail('Decoded account message exceeded the supported size.')
            payload = json.loads(raw)
            self.state.consume(payload)
        except (ValueError, UnicodeError, zlib.error):
            # Unrelated frames are not account data; never persist their contents.
            pass
        except Exception:
            self.state.fail('Could not decode this game message. Stop sync and check for an adapter update.')


# Importing AccountState in offline tests does not launch a proxy or touch configuration.
if __name__.startswith('__mitmproxy'):
    config = json.loads(Path(__file__).with_name('session.json').read_text(encoding='utf-8-sig'))
    addons = [AccountAddon(config)]
