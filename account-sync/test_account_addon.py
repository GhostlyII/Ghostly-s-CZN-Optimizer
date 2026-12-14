import gzip
import json
import tempfile
import unittest
from unittest import mock
from pathlib import Path
from types import SimpleNamespace
import account_addon
from account_addon import AccountAddon, AccountState


class StateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.state = AccountState(self.root, 'global')

    def login(self):
        self.state.consume([{'res': 'ok', 'user': {'id': 123, 'auth_id': 'SECRET'}},
                            {'res': 'ok', 'piece_items': [{'id': 11, 'level': 3}]},
                            {'res': 'ok', 'characters': [{'res_id': 1001}, {'id': 22, 'res_id': 9001}]}])

    def snapshot(self):
        return json.loads((self.root / 'snapshot.json').read_text(encoding='utf-8'))

    def test_waits_for_account_inventory_and_roster(self):
        self.state.consume({'res': 'ok', 'piece_items': []})
        self.assertFalse(self.state.complete)
        self.assertFalse((self.root / 'snapshot.json').exists())
        self.state.consume({'res': 'ok', 'user': {'id': 123}})
        self.state.consume({'res': 'ok', 'characters': []})
        self.assertTrue(self.state.complete)  # A legitimate empty account is supported.

    def test_batch_commits_once_and_drops_authentication_fields(self):
        self.login()
        result = self.snapshot()
        self.assertEqual(result['account_sync']['revision'], 1)
        self.assertNotIn('SECRET', json.dumps(result))
        self.assertNotIn('user', result['characters'])

    def test_partial_roster_preserves_character_and_partner_instances(self):
        self.login()
        self.state.consume({'res': 'ok', 'characters': [{'res_id': 1001, 'level': 5}]})
        self.state.consume({'res': 'ok', 'char': {'res_id': 1002}})
        rows = self.snapshot()['characters']['characters']
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[0]['level'], 5)
        self.assertTrue(any(row.get('id') == 22 for row in rows))

    def test_upgrade_and_displaced_piece_update_by_id_without_duplicates(self):
        self.login()
        self.state.consume({'res': 'ok', 'piece': {'id': 11, 'level': 5}, 'equippedPiece': {'id': 12}})
        self.assertEqual(self.snapshot()['inventory']['piece_items'], [{'id': 11, 'level': 5}, {'id': 12}])

    def test_partial_inventory_never_implies_deletion(self):
        self.login()
        self.state.consume({'res': 'ok', 'piece_items': [{'id': 12}]})
        self.assertEqual(len(self.state.pieces), 2)

    def test_second_account_invalidates_snapshot_instead_of_mixing(self):
        self.login()
        old = (self.root / 'snapshot.json').read_bytes()
        self.state.consume([{'res': 'ok', 'piece': {'id': 999}}, {'res': 'ok', 'user': {'id': 456}}])
        self.assertTrue(self.state.blocked)
        self.assertFalse(self.state.complete)
        self.assertNotIn('999', self.state.pieces)
        self.assertEqual((self.root / 'snapshot.json').read_bytes(), old)
        self.assertIsNotNone(json.loads((self.root / 'status.json').read_text())['error'])

    def test_two_accounts_in_initial_batch_produce_no_snapshot(self):
        self.state.consume([{'res': 'ok', 'user': {'id': 1}}, {'res': 'ok', 'user': {'id': 2}}])
        self.assertTrue(self.state.blocked)
        self.assertFalse((self.root / 'snapshot.json').exists())

    def test_unrelated_and_failed_responses_do_not_mark_inventory_complete(self):
        self.state.consume([{'res': 'error', 'piece_items': []}, 'unknown', {'res': 'ok', 'battle': {}}])
        self.assertFalse(self.state.have_inventory)

    def test_binary_gzip_frame_uses_same_batch_state(self):
        addon = AccountAddon(dict(output=str(self.root), region='asia'))
        payload = [{'res': 'ok', 'user': {'id': 1}, 'piece_items': [], 'characters': []}]
        message = SimpleNamespace(from_client=False, is_text=False, content=gzip.compress(json.dumps(payload).encode()))
        addon.websocket_message(SimpleNamespace(websocket=SimpleNamespace(messages=[message])))
        self.assertTrue(addon.state.complete)
        self.assertEqual(addon.state.region, 'asia')

    def test_client_messages_are_never_consumed_or_logged(self):
        addon = AccountAddon(dict(output=str(self.root), region='global'))
        message = SimpleNamespace(from_client=True, is_text=True, content=b'{"secret":"password"}')
        addon.websocket_message(SimpleNamespace(websocket=SimpleNamespace(messages=[message])))
        self.assertEqual(sorted(p.name for p in self.root.iterdir()), ['status.json'])

    def test_upstream_routing_keeps_hostname_for_certificate_verification(self):
        addon = AccountAddon(dict(output=str(self.root), region='global', upstream='192.0.2.3', host='game.example'))
        server = SimpleNamespace()
        addon.server_connect(SimpleNamespace(server=server))
        self.assertEqual(server.address, ('192.0.2.3', 13701))
        self.assertEqual(server.sni, 'game.example')

    def test_savedata_keeps_relics_score_mark_and_slots_only(self):
        self.login()
        self.assertNotIn('savedata', self.snapshot())
        self.state.consume([{'res': 'ok', 'savedata': [
            {'id': 501, 'user_id': 'SECRET', 'char_res_id': 30047, 'name': 'Main', 'point': 66100, 'bookmark_slot': 3, 'lock': True,
             'equip_datas': [{'res_id': 'eq_p_sec_001', 'star_grade': 5}, {'bad': 1}], 'card_datas': [{'res_id': 'c_1'}]},
            {'id': 502, 'char_res_id': 30047, 'point': 100, 'equip_datas': None},
            {'char_res_id': 1}, 'junk']},
            {'res': 'ok', 'savedata_slot_entities': {'30047': {'1': {'savedata_id': '501'}, '2': {'savedata_id': '-1'}}, '1': 'x'}}])
        snap = self.snapshot()['savedata']
        saves = {s['id']: s for s in snap['saves']}
        self.assertEqual(set(saves), {'501', '502'})
        self.assertEqual(saves['501'], {'id': '501', 'char_res_id': 30047, 'name': 'Main', 'point': 66100, 'bookmark_slot': 3,
                                        'lock': True, 'equip_datas': [{'res_id': 'eq_p_sec_001', 'star_grade': 5}]})
        self.assertEqual(saves['502']['equip_datas'], [])
        self.assertEqual(snap['slots'], {'30047': {'1': '501'}})
        self.assertNotIn('SECRET', json.dumps(snap))
        self.assertFalse(snap['complete'])
        # A later login list (with the fragments) replaces the saves: 502 was deleted in the game.
        self.state.consume({'res': 'ok', 'piece_items': [], 'savedata': [{'id': 501, 'char_res_id': 30047, 'equip_datas': []}]})
        self.assertEqual([s['id'] for s in self.snapshot()['savedata']['saves']], ['501'])
        self.assertTrue(self.snapshot()['savedata']['complete'])
        # A list without the fragments is merged.
        self.state.consume({'res': 'ok', 'savedata': [{'id': 503, 'char_res_id': 30047, 'equip_datas': []}]})
        self.assertEqual(sorted(s['id'] for s in self.snapshot()['savedata']['saves']), ['501', '503'])


if __name__ == '__main__':
    unittest.main()
