#!/usr/bin/env python3
"""
Turns an equirectangular HDR photo (scene-linear, Rec.709 primaries) into a framed 16:9
Apple Log frame, the way an iPhone records one:
  scene-linear light -> exposure -> Rec.2020 -> sensor-like noise -> Apple Log curve -> 8-bit JPEG.

Needs numpy, opencv-python-headless (to read .hdr) and pillow.
Usage:
  make-samples.py in.hdr out.jpg --yaw 45 --pitch -6 [--fov 74] [--ev 0] [--size 1600x900] [--preview p.jpg]
"""
import argparse

import cv2
import numpy as np
from PIL import Image

# Apple Log curve (Apple Log Profile white paper, 2023)
R0, RT, C, B, G, D = -0.05641088, 0.01, 47.28711236, 0.00964052, 0.08550479, 0.69336945
# linear Rec.709 -> linear Rec.2020 (ITU-R BT.2087)
M709_2020 = np.array([
    [0.6274039, 0.3292830, 0.0433131],
    [0.0690973, 0.9195404, 0.0113623],
    [0.0163914, 0.0880133, 0.8955953],
])


def apple_log(x):
    log_part = G * np.log2(np.maximum(x, RT) + B) + D
    toe = C * np.square(np.maximum(x, R0) - R0)
    return np.where(x >= RT, log_part, np.where(x >= R0, toe, 0.0))


def reproject(eq, w, h, yaw, pitch, hfov):
    """Pinhole view of an equirectangular panorama, bilinear sampling."""
    hs, ws = eq.shape[:2]
    t = np.tan(np.radians(hfov) / 2)
    xs = ((np.arange(w) + 0.5) / w * 2 - 1) * t
    ys = -((np.arange(h) + 0.5) / h * 2 - 1) * t * h / w
    X, Y = np.meshgrid(xs, ys)
    p = np.radians(pitch)
    Y2 = Y * np.cos(p) + np.sin(p)
    Z2 = -Y * np.sin(p) + np.cos(p)
    lon = np.arctan2(X, Z2) + np.radians(yaw)
    lat = np.arctan2(Y2, np.hypot(X, Z2))
    u = ((lon / (2 * np.pi) + 0.5) % 1.0) * ws - 0.5
    v = (0.5 - lat / np.pi) * hs - 0.5
    x0 = np.floor(u).astype(np.int64)
    y0 = np.floor(v).astype(np.int64)
    fx = (u - x0)[..., None].astype(np.float32)
    fy = (v - y0)[..., None].astype(np.float32)
    x1 = (x0 + 1) % ws
    x0 = x0 % ws
    y1 = np.clip(y0 + 1, 0, hs - 1)
    y0 = np.clip(y0, 0, hs - 1)
    top = eq[y0, x0] * (1 - fx) + eq[y0, x1] * fx
    bottom = eq[y1, x0] * (1 - fx) + eq[y1, x1] * fx
    return top * (1 - fy) + bottom * fy


def preview_709(lin709):
    """Neutral Rec.709 view with the same filmic curve as Teinte's engine (for checking exposure)."""
    c, x_max, mid_code = 1.5, 12.0, 0.42
    dmid = mid_code ** 2.4
    a, b = 0.18 ** c, x_max ** c
    K = a * b * (1 - dmid) / (dmid * b - a)
    wt = (b + K) / b
    p = np.power(np.maximum(lin709, 0), c)
    d = np.minimum(wt * p / (p + K), 1.0)
    return np.power(d, 1 / 2.4)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('out')
    ap.add_argument('--yaw', type=float, default=0)
    ap.add_argument('--pitch', type=float, default=0)
    ap.add_argument('--fov', type=float, default=74)
    ap.add_argument('--ev', type=float, default=0, help='exposure offset from automatic (stops)')
    ap.add_argument('--size', default='1600x900')
    ap.add_argument('--seed', type=int, default=7)
    ap.add_argument('--preview')
    args = ap.parse_args()
    w, h = (int(v) for v in args.size.split('x'))

    bgr = cv2.imread(args.src, cv2.IMREAD_ANYDEPTH | cv2.IMREAD_COLOR)
    if bgr is None:
        raise SystemExit('cannot read ' + args.src)
    eq = bgr[..., ::-1].astype(np.float32)
    # render at twice the size, then average down: no aliasing on fine detail
    lin = reproject(eq, w * 2, h * 2, args.yaw, args.pitch, args.fov)
    del eq
    lin = cv2.resize(lin, (w, h), interpolation=cv2.INTER_AREA).astype(np.float64)

    # automatic exposure: log-average luminance of the frame (without the brightest 2%) -> 18% grey
    Y = lin @ np.array([0.2126, 0.7152, 0.0722])
    core = Y[int(h * 0.1):int(h * 0.9), int(w * 0.1):int(w * 0.9)]
    sel = core[core < np.percentile(core, 98)]
    key = float(np.exp(np.mean(np.log(np.maximum(sel, 1e-6)))))
    gain = 0.18 / key * 2 ** args.ev
    lin *= gain

    rng = np.random.default_rng(args.seed)
    lin2020 = lin @ M709_2020.T
    # photon + read noise, mostly luminance-correlated like a phone sensor
    sigma = np.sqrt(np.maximum(lin2020, 0) * 4e-5 + 2.5e-7)
    shared = rng.standard_normal(lin2020.shape[:2])[..., None]
    lin2020 += sigma * (0.8 * shared + 0.6 * rng.standard_normal(lin2020.shape))
    code = apple_log(lin2020)
    dither = rng.random(code.shape) - rng.random(code.shape)
    q = np.clip(np.floor(code * 255 + 0.5 + dither * 0.5), 0, 255).astype(np.uint8)
    Image.fromarray(q, 'RGB').save(args.out, quality=93, subsampling=0, optimize=True, progressive=True)

    clipped = float(np.mean(code.max(axis=2) >= 0.999))
    print(f'{args.out}: gain {gain:.4f} ({np.log2(gain):+.2f} EV), key {key:.4f}, '
          f'code range {code.min():.3f}..{code.max():.3f}, clipped {clipped * 100:.2f}%')
    if args.preview:
        pv = np.clip(preview_709(lin) * 255 + 0.5, 0, 255).astype(np.uint8)
        Image.fromarray(pv, 'RGB').save(args.preview, quality=88)


if __name__ == '__main__':
    main()
