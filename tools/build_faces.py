"""Build private face meshes from local photos with an offline MediaPipe model.

Requires mediapipe, NumPy, Pillow, and SciPy. The face landmarker task and
MediaPipe canonical_face_model.obj are supplied by the caller.
"""

import argparse
import json
from pathlib import Path

import mediapipe as mp
from mediapipe.tasks.python import vision
import numpy as np
from PIL import Image, ImageDraw, ImageOps
from scipy.ndimage import distance_transform_edt
from scipy.spatial import Delaunay


FACE_OVAL = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
    397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
    172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
]
FACE_LANDMARK_COUNT = 468
TEXTURE_SIZE = (384, 384)


def face_geometry(landmarks, image_size, reference):
    width, height = image_size
    points = landmarks * [width, -height, -width]
    points -= points.mean(axis=0)
    reference = reference - reference.mean(axis=0)

    # Fit a rigid rotation to the canonical face to remove head tilt.
    left, _, right = np.linalg.svd(points.T @ reference)
    left[:, -1] *= np.linalg.det(left @ right)
    rotation = left @ right
    frontal = points @ rotation

    # Rotate the projection in its own plane. This keeps all its triangles
    # aligned with the source texture when the estimated depth varies sharply.
    roll = np.arctan2(rotation[1, 0], rotation[0, 0])
    cosine, sine = np.cos(roll), np.sin(roll)
    plane = points[:, :2] @ [[cosine, -sine], [sine, cosine]]
    lower, upper = plane.min(axis=0), plane.max(axis=0)
    xy = ((plane - lower) / (upper - lower) * 2 - 1) * [0.18, 0.23]

    # Damp depth-estimation noise using the reference, while preserving the relief
    # in the specific photograph. Landmark 1 is the tip of the nose.
    depth = np.column_stack([frontal[:, 2], reference[:, 2]])
    baseline = np.percentile(depth[FACE_OVAL], 8, axis=0)
    normalized = (depth - baseline) / (depth[1] - baseline)
    z = 0.102 + np.clip(normalized @ [0.68, 0.32], 0, 1.04) * 0.100

    return np.column_stack([xy, z])


def face_indices(xy):
    candidates = Delaunay(xy).simplices
    centers_x, centers_y = xy[candidates].mean(axis=1).T
    outline = xy[FACE_OVAL]
    inside = np.zeros(len(candidates), dtype=bool)
    for (x1, y1), (x2, y2) in zip(outline, np.roll(outline, -1, axis=0)):
        crosses = (y1 > centers_y) != (y2 > centers_y)
        if y1 != y2:
            inside ^= crosses & (centers_x < (x2 - x1) * (centers_y - y1) / (y2 - y1) + x1)

    faces = candidates[inside]
    a, b, c = xy[faces].transpose(1, 0, 2)
    signed_area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    faces[signed_area < 0] = faces[signed_area < 0, ::-1]
    return faces


def face_texture(photo, pixels):
    lower = np.maximum(np.floor(pixels.min(axis=0)) - 12, 0).astype(int)
    upper = np.minimum(np.ceil(pixels.max(axis=0)) + 12, photo.size).astype(int)
    crop = photo.crop((*lower, *upper))
    local = pixels - lower

    # Median cheek color gives the textured face and the rest of the head a
    # shared base color. Masks keep all surrounding scenery out of the texture.
    skin_samples = []
    for sample in local[[50, 101, 123, 280, 330, 352]]:
        x, y = sample.round().astype(int)
        skin_samples.append(np.asarray(crop.crop((x - 6, y - 6, x + 7, y + 7))).reshape(-1, 3))
    skin = tuple(np.median(np.concatenate(skin_samples), axis=0).round().astype(int))

    mask = Image.new('L', crop.size)
    ImageDraw.Draw(mask).polygon([tuple(point) for point in local[FACE_OVAL]], fill=255)
    outside = np.asarray(mask) == 0
    distance, nearest = distance_transform_edt(outside, return_indices=True)
    texture = np.asarray(crop)[tuple(nearest)]
    # Extend the nearest face edge by a few pixels for texture filtering.
    texture[distance > 5] = skin
    clean_texture = Image.fromarray(texture).resize(TEXTURE_SIZE, Image.Resampling.LANCZOS)

    uvs = local / np.array(crop.size)
    uvs[:, 1] = 1 - uvs[:, 1]
    return uvs, clean_texture, '#{:02x}{:02x}{:02x}'.format(*skin)


def build_photo(landmarker, source, quarter_turns, reference, output):
    with Image.open(source) as original:
        photo = ImageOps.exif_transpose(original).convert('RGB').rotate(-90 * quarter_turns, expand=True)
    source_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(photo))
    result = landmarker.detect(source_image)
    if not result.face_landmarks:
        raise ValueError(f'No face detected in {source}')

    # Exclude the ten iris landmarks, which overlap the eye surface in a front projection.
    landmarks = np.array([(p.x, p.y, p.z) for p in result.face_landmarks[0][:FACE_LANDMARK_COUNT]])
    positions = face_geometry(landmarks, photo.size, reference)
    indices = face_indices(positions[:, :2])
    uvs, texture, skin = face_texture(photo, landmarks[:, :2] * photo.size)
    mesh = {
        'positions': positions.round(7).ravel().tolist(),
        'uvs': uvs.round(7).ravel().tolist(),
        'indices': indices.ravel().tolist(),
        'skin': skin,
    }
    output.with_suffix('.json').write_text(json.dumps(mesh, separators=(',', ':')) + '\n')
    texture.save(output.with_suffix('.jpg'), quality=90, optimize=True, subsampling=0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--landmarker', type=Path, required=True, help='Local face landmarker .task file')
    parser.add_argument('--canonical', type=Path, required=True, help='Local MediaPipe canonical face .obj file')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--quarter-turns', type=int, choices=range(4), default=0, help='Clockwise turns after reading EXIF orientation')
    parser.add_argument('guest', type=Path)
    parser.add_argument('host', type=Path)
    args = parser.parse_args()

    lines = args.canonical.read_text().splitlines()
    reference = np.array([line.split()[1:4] for line in lines if line.startswith('v ')], dtype=float)
    if reference.shape != (FACE_LANDMARK_COUNT, 3):
        parser.error('The canonical face must contain 468 vertices')

    args.output.mkdir(parents=True, exist_ok=True)
    options = vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(args.landmarker)))
    with vision.FaceLandmarker.create_from_options(options) as landmarker:
        build_photo(landmarker, args.guest, args.quarter_turns, reference, args.output / 'guest')
        build_photo(landmarker, args.host, args.quarter_turns, reference, args.output / 'host')


if __name__ == '__main__':
    main()
