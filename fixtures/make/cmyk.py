# Makes CMYK JPEG and TIFF fixtures with made-up profiles (ICC v2 lut16 Lab, ICC v4 lutAtoB XYZ).
import struct, io, sys
from PIL import Image
OUT = sys.argv[1]
W, H = 64, 48

def lin_rgb(c, m, y, k):
    paper = 0.92
    r = (1 - 0.95*c) * (1 - 0.15*m) * (1 - 0.05*y)
    g = (1 - 0.20*c) * (1 - 0.95*m) * (1 - 0.10*y)
    b = (1 - 0.10*c) * (1 - 0.25*m) * (1 - 0.95*y)
    f = paper * (1 - 0.93*k)
    return r*f, g*f, b*f

M = [[0.4360747, 0.3850649, 0.1430804], [0.2225045, 0.7168786, 0.0606169], [0.0139322, 0.0971045, 0.7141733]]  # linear sRGB -> XYZ D50
def xyz(c, m, y, k):
    rgb = lin_rgb(c, m, y, k)
    return [sum(M[i][j]*rgb[j] for j in range(3)) for i in range(3)]
WHITE = (0.9642, 1.0, 0.8249)
def lab(c, m, y, k):
    X = xyz(c, m, y, k)
    f = lambda t: t ** (1/3) if t > (6/29)**3 else t / (3*(6/29)**2) + 4/29
    fx, fy, fz = (f(X[i]/WHITE[i]) for i in range(3))
    return 116*fy - 16, 500*(fx - fy), 200*(fy - fz)

gain = lambda v: v ** 0.8  # dot gain, as input curves
def s15(v): return struct.pack('>i', round(v * 65536))
def pad(b): return b + b'\0' * (-len(b) % 4)

def tag_table(tags):
    count = len(tags); at = 128 + 4 + 12*count; table = struct.pack('>I', count); data = b''
    for sig, body in tags:
        body = pad(body); table += sig.encode() + struct.pack('>II', at + len(data), len(body)); data += body
    return table + data

def profile(version, pcs, tags):
    body = tag_table(tags)
    size = 128 + len(body)
    header = struct.pack('>I', size) + b'none' + version + b'prtr' + b'CMYK' + pcs + b'\0'*12 + b'acsp' + b'\0'*4 + b'\0'*4 + b'\0'*4 + b'\0'*4 + b'\0'*8 + struct.pack('>I', 0) + s15(0.9642) + s15(1.0) + s15(0.8249) + b'\0'*4 + b'\0'*16 + b'\0'*28
    assert len(header) == 128, len(header)
    return header + body

def wtpt(): return b'XYZ \0\0\0\0' + s15(0.9642) + s15(1.0) + s15(0.8249)

def v2():
    G = 9; N = 256
    t = b'mft2\0\0\0\0' + bytes([4, 3, G, 0]) + b''.join(s15(v) for v in (1,0,0,0,1,0,0,0,1)) + struct.pack('>HH', N, 2)
    for _ in range(4): t += b''.join(struct.pack('>H', round(gain(i/(N-1))*65535)) for i in range(N))
    for c in range(G):
        for m in range(G):
            for y in range(G):
                for k in range(G):
                    L, a, b = lab(c/(G-1), m/(G-1), y/(G-1), k/(G-1))
                    enc = [L/100*65280, (a+128)*256, (b+128)*256]
                    t += b''.join(struct.pack('>H', max(0, min(65535, round(v)))) for v in enc)
    for _ in range(3): t += struct.pack('>HH', 0, 65535)
    desc = b'desc\0\0\0\0' + struct.pack('>I', 9) + b'test v2\0\0' + b'\0'*12 + b'\0'*67
    return profile(b'\x02\x10\0\0', b'Lab ', [('desc', desc), ('wtpt', wtpt()), ('A2B0', t)])

def curv_gamma(g): return pad(b'curv\0\0\0\0' + struct.pack('>IH', 1, round(g*256)))
def para_gamma(g): return pad(b'para\0\0\0\0' + struct.pack('>HH', 0, 0) + s15(g))
def v4():
    G = 5
    a_curves = b''.join(curv_gamma(0.8) for _ in range(4))
    clut = bytes([G]*4) + b'\0'*12 + bytes([2, 0, 0, 0])
    for c in range(G):
        for m in range(G):
            for y in range(G):
                for k in range(G):
                    X = xyz(c/(G-1), m/(G-1), y/(G-1), k/(G-1))
                    clut += b''.join(struct.pack('>H', max(0, min(65535, round(v*32768)))) for v in X)
    clut = pad(clut)
    m_curves = b''.join(para_gamma(1.0) for _ in range(3))
    matrix = b''.join(s15(v) for v in (1,0,0, 0,1,0, 0,0,1, 0,0,0))
    b_curves = b''.join(pad(b'curv\0\0\0\0' + struct.pack('>I', 0)) for _ in range(3))
    head = 32
    off_b = head; off_mat = off_b + len(b_curves); off_m = off_mat + len(matrix); off_clut = off_m + len(m_curves); off_a = off_clut + len(clut)
    t = b'mAB \0\0\0\0' + bytes([4, 3, 0, 0]) + struct.pack('>IIIII', off_b, off_mat, off_m, off_clut, off_a) + b_curves + matrix + m_curves + clut + a_curves
    text = 'test v4'.encode('utf-16-be')
    desc = b'mluc\0\0\0\0' + struct.pack('>II', 1, 12) + b'enUS' + struct.pack('>II', len(text), 28) + text
    return profile(b'\x04\x30\0\0', b'XYZ ', [('desc', desc), ('wtpt', wtpt()), ('A2B0', t)])

# The gradient of the other fixtures, in inks: cyan grows to the right, magenta down,
# yellow and black in bands.
img = Image.new('CMYK', (W, H))
px = img.load()
for yy in range(H):
    for xx in range(W):
        px[xx, yy] = (round(255*xx/(W-1)), round(255*yy/(H-1)), (xx//8)*36 % 256, (yy//12)*60)
for name, icc in (('cmyk.jpg', v2()), ('cmyk-v4.jpg', v4()), ('cmyk-no-profile.jpg', None)):
    args = dict(quality=95, subsampling=0)
    if icc: args['icc_profile'] = icc
    img.save(f'{OUT}/{name}', **args)
    if icc: open(f'{OUT}/{name}.icc', 'wb').write(icc)
img.save(f'{OUT}/cmyk.tif', compression='tiff_lzw', icc_profile=v2())
print('ok')
