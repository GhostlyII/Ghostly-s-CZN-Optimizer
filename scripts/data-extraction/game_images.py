r"""Reading the game's images from a CZN Ripper extraction.

The ripper leaves many images in the game's own texture format under a .png name ("SCT2 ConvertToRGBA:
RGBA buffer invalid size"). load() reads both kinds:

  real PNG files                as they are
  SCT2 textures ("SCT2" magic)  72-byte header (sizes at 0x18, data offset at 0x0C, flags at 0x20) +
                                ASTC 4x4 blocks (1 byte per pixel), LZ4-compressed when flag 0x80000000
                                is set; decoded with texture2ddecoder

Needs Pillow and texture2ddecoder:  py -m pip install Pillow texture2ddecoder
"""
import struct

import texture2ddecoder
from PIL import Image


def lz4_block(src: bytes, out_size: int) -> bytes:
    """LZ4 block-format decompression (no frame header); pure Python, no lz4 package needed."""
    dst = bytearray()
    i, n = 0, len(src)
    while i < n:
        token = src[i]
        i += 1
        lit = token >> 4
        if lit == 15:
            while True:
                b = src[i]
                i += 1
                lit += b
                if b != 255:
                    break
        dst += src[i:i + lit]
        i += lit
        if i >= n:
            break
        off = src[i] | (src[i + 1] << 8)
        i += 2
        ml = token & 15
        if ml == 15:
            while True:
                b = src[i]
                i += 1
                ml += b
                if b != 255:
                    break
        ml += 4
        start = len(dst) - off
        if off >= ml:
            dst += dst[start:start + ml]
        else:
            for k in range(ml):
                dst.append(dst[start + k])
    if len(dst) != out_size:
        raise ValueError(f"LZ4: got {len(dst)} bytes, expected {out_size}")
    return bytes(dst)


def read_sct2(data: bytes) -> Image.Image:
    data_at = struct.unpack_from("<I", data, 0x0C)[0]
    pw, ph, w, h = struct.unpack_from("<HHHH", data, 0x18)
    flags = struct.unpack_from("<I", data, 0x20)[0]
    if flags & 0x80000000:
        # LZ4-compressed: uncompressed size, compressed size, then the block data.
        raw_size, comp_size = struct.unpack_from("<II", data, data_at)
        raw = lz4_block(data[data_at + 8:data_at + 8 + comp_size], raw_size)
    else:
        # Stored as is right after the header.
        raw = data[data_at:data_at + pw * ph]
    if len(raw) != pw * ph:
        raise ValueError(f"unexpected texture size {len(raw)} for {pw}x{ph} (only ASTC 4x4 is known)")
    rgba = texture2ddecoder.decode_astc(raw, pw, ph, 4, 4)
    return Image.frombytes("RGBA", (pw, ph), rgba, "raw", "BGRA").crop((0, 0, w, h))


def load(path: str) -> Image.Image:
    data = open(path, "rb").read()
    if data[:4] == b"SCT2":
        return read_sct2(data)
    im = Image.open(path)
    im.load()
    return im.convert("RGBA")



def trim_transparent_edges(im: Image.Image) -> Image.Image:
    """The ripper saves some textures at their padded size (e.g. 1600x788 for a 1595x783 picture); the
    padding is fully transparent. For opaque pictures (the class art) it is cut off: the picture is
    cropped to the area that is not fully transparent."""
    box = im.convert("RGBA").getchannel("A").getbbox()
    return im.crop(box) if box and box != (0, 0, im.width, im.height) else im
