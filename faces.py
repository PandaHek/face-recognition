import hashlib

import cv2
import numpy as np

import db

FACE_SIZE = (200, 200)
# LBPH predict() returns a distance. Lower means a closer match.
MATCH_THRESHOLD = 70
# Stricter than live recognize: only block enroll when we are sure it is the same face.
# Live matching at 70 still works; false "already enrolled" needs a much closer score.
DUPLICATE_THRESHOLD = 48
SAMPLES_PER_PERSON = 25
# LBPH predicts with the single nearest stored sample, so a person with many
# more samples gets more chances to be "nearest" and wins borderline frames.
# Training uses at most this many (the most recent) samples per person.
MAX_TRAIN_SAMPLES = 30

_cascade = cv2.CascadeClassifier(
    cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
)
# CLAHE (Contrast Limited Adaptive Histogram Equalization) splits the face into
# an 8x8 grid of tiles (64 tiles, 25x25 px each on a 200x200 face) and
# equalizes each tile separately, so a shadow on one side of the face is
# corrected locally instead of being averaged into one global histogram like
# equalizeHist does. clipLimit caps each histogram bin at 2x the average bin
# height so flat regions don't turn into amplified noise.
_clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))


def open_camera():
    camera = cv2.VideoCapture(0, cv2.CAP_DSHOW)
    if not camera.isOpened():
        camera = cv2.VideoCapture(0)
    return camera


def detect_faces(gray, min_size=(80, 80), min_neighbors=5):
    return _cascade.detectMultiScale(
        gray, scaleFactor=1.1, minNeighbors=min_neighbors, minSize=min_size
    )


def crop_face(gray, box):
    x, y, w, h = box
    face = gray[y : y + h, x : x + w]
    return normalize(cv2.resize(face, FACE_SIZE))


def normalize(face):
    """Lighting normalization applied to every face before training/prediction."""
    return _clahe.apply(face)


def save_sample(person_id, face, index):
    folder = db.FACES / str(person_id)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{index:02d}.jpg"
    cv2.imwrite(str(path), face)


def sample_paths(folder):
    """A person's sample files in capture order.

    Sorted by the number in the file name, not alphabetically: "100.jpg"
    must come after "11.jpg".
    """
    def key(path):
        return (0, int(path.stem)) if path.stem.isdigit() else (1, path.stem)

    return sorted(folder.glob("*.jpg"), key=key)


def next_sample_index(person_id):
    """One past the highest existing index, so a gap never overwrites a file."""
    folder = db.FACES / str(person_id)
    if not folder.exists():
        return 0
    numbers = [int(p.stem) for p in folder.glob("*.jpg") if p.stem.isdigit()]
    return max(numbers) + 1 if numbers else 0


def sample_count(person_id):
    folder = db.FACES / str(person_id)
    return len(list(folder.glob("*.jpg"))) if folder.exists() else 0


def largest_face(gray):
    boxes = detect_faces(gray)
    if len(boxes) == 0:
        return None
    return max(boxes, key=lambda box: box[2] * box[3])


def face_from_bgr(image, loose=False):
    """Crop and normalize the largest face in a BGR image. Returns None if none.

    loose=True uses a smaller min face size and fewer neighbors, which helps
    gallery selfies, mirrors, and glasses that the strict live detector misses.
    """
    if image is None or image.size == 0:
        return None
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    if loose:
        boxes = detect_faces(gray, min_size=(40, 40), min_neighbors=3)
        if len(boxes) == 0:
            boxes = detect_faces(gray, min_size=(30, 30), min_neighbors=2)
        box = max(boxes, key=lambda b: b[2] * b[3]) if len(boxes) else None
    else:
        box = largest_face(gray)
    if box is None:
        return None
    return crop_face(gray, box)


def decode_image_bytes(data):
    array = np.frombuffer(data, dtype=np.uint8)
    return cv2.imdecode(array, cv2.IMREAD_COLOR)


def _augment_face(face, seed):
    """Tiny lighting/geometry jitter so duplicated gallery samples are not identical."""
    rng = np.random.default_rng(seed)
    h, w = face.shape[:2]
    angle = float(rng.uniform(-6, 6))
    scale = float(rng.uniform(0.94, 1.06))
    matrix = cv2.getRotationMatrix2D((w / 2, h / 2), angle, scale)
    out = cv2.warpAffine(face, matrix, (w, h), borderMode=cv2.BORDER_REFLECT)
    alpha = float(rng.uniform(0.85, 1.15))
    beta = float(rng.uniform(-18, 18))
    return cv2.convertScaleAbs(out, alpha=alpha, beta=beta)


def pad_faces(faces_list, target=SAMPLES_PER_PERSON):
    """Fill up to the training quota with lightly varied versions of the photos.

    The originals are kept first. Every extra sample is a jittered version
    (small rotation, scale and brightness change), never an exact copy: a copy
    adds no information, it only makes LBPH look more certain than it is.
    """
    if not faces_list:
        return []
    if len(faces_list) >= target:
        return list(faces_list[:target])

    padded = list(faces_list)
    seed = 0
    while len(padded) < target:
        source = faces_list[len(padded) % len(faces_list)]
        padded.append(_augment_face(source, seed))
        seed += 1
    return padded


def enroll_faces(person_id, faces_list):
    """Save a list of already-cropped face images and retrain. Returns sample count."""
    start = next_sample_index(person_id)
    for offset, face in enumerate(faces_list):
        save_sample(person_id, face, start + offset)
    return train()


def annotate_frame(frame, recognizer, smoother=None, draw=False, max_side=480):
    """Detect faces, identify them, optionally smooth.

    Returns (frame, list of match dicts). Each match includes a normalized
    box {x,y,w,h} in 0..1 so the web UI can draw themed overlays.
    Set draw=True only for the CLI OpenCV window.
    max_side downscales detection for speed; boxes are mapped back to full size.
    """
    gray_full = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    frame_h, frame_w = gray_full.shape[:2]
    scale = 1.0
    gray = gray_full
    longest = max(frame_w, frame_h)
    if longest > max_side:
        scale = max_side / float(longest)
        gray = cv2.resize(
            gray_full,
            (int(frame_w * scale), int(frame_h * scale)),
            interpolation=cv2.INTER_AREA,
        )

    raw = []
    for box in detect_faces(gray, min_size=(48, 48), min_neighbors=4):
        x, y, w, h = [int(v / scale) for v in box]
        # Clamp to full-resolution bounds.
        x = max(0, min(x, frame_w - 1))
        y = max(0, min(y, frame_h - 1))
        w = max(1, min(w, frame_w - x))
        h = max(1, min(h, frame_h - y))
        full_box = (x, y, w, h)
        label, distance = identify(recognizer, crop_face(gray_full, full_box))
        raw.append((full_box, label, distance))

    if smoother is None:
        results = [(box, label, False, distance) for box, label, distance in raw]
    else:
        smoothed = smoother.update([(box, label) for box, label, _ in raw])
        by_box = {tuple(box): distance for box, _, distance in raw}
        results = [
            (box, label, confirmed, by_box.get(tuple(box), 0.0))
            for box, label, confirmed in smoothed
        ]

    matches = []
    for box, person_id, confirmed, distance in results:
        x, y, w, h = [int(v) for v in box]
        person = db.get_person(person_id) if person_id is not None else None
        if person is None:
            color = (0, 0, 220)
            lines = ["Unknown"]
            match = {
                "name": None,
                "roll_number": None,
                "branch": None,
                "distance": float(distance),
                "confirmed": False,
            }
        else:
            color = (0, 200, 0)
            lines = [person["name"], person["roll_number"], person["branch"]]
            match = {
                "name": person["name"],
                "roll_number": person["roll_number"],
                "branch": person["branch"],
                "distance": float(distance),
                "confirmed": bool(confirmed),
                "id": person["id"],
            }
        match["box"] = {
            "x": x / frame_w,
            "y": y / frame_h,
            "w": w / frame_w,
            "h": h / frame_h,
        }
        matches.append(match)
        if draw:
            cv2.rectangle(frame, (x, y), (x + w, y + h), color, 2)
            origin_y = max(20, y - 10 - 22 * (len(lines) - 1))
            for index, line in enumerate(lines):
                cv2.putText(
                    frame,
                    line,
                    (x, origin_y + index * 22),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.6,
                    color,
                    2,
                )
    return frame, matches


def train():
    samples = []
    labels = []
    if not db.FACES.exists():
        return 0
    for folder in sorted(db.FACES.iterdir()):
        # Only numeric folders are people (folder name = database id / label).
        if not folder.is_dir() or not folder.name.isdigit():
            continue
        person_id = int(folder.name)
        seen = set()
        person_samples = []
        for path in sample_paths(folder):
            data = path.read_bytes()
            digest = hashlib.md5(data).hexdigest()
            if digest in seen:  # exact duplicate file: no new information
                continue
            seen.add(digest)
            image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_GRAYSCALE)
            if image is None:
                continue
            person_samples.append(cv2.resize(image, FACE_SIZE))
        # Keep the most recent samples so everyone is represented equally.
        person_samples = person_samples[-MAX_TRAIN_SAMPLES:]
        samples.extend(person_samples)
        labels.extend([person_id] * len(person_samples))
    if not samples:
        if db.MODEL.exists():
            db.MODEL.unlink()
        return 0
    recognizer = cv2.face.LBPHFaceRecognizer_create()
    recognizer.train(samples, np.array(labels))
    db.DATA.mkdir(parents=True, exist_ok=True)
    recognizer.write(str(db.MODEL))
    return len(samples)


def load_recognizer():
    if not db.MODEL.exists():
        return None
    recognizer = cv2.face.LBPHFaceRecognizer_create()
    recognizer.read(str(db.MODEL))
    return recognizer


def identify(recognizer, face, threshold=None):
    label, distance = recognizer.predict(face)
    limit = MATCH_THRESHOLD if threshold is None else threshold
    if distance > limit:
        return None, distance
    return label, distance


def find_existing_person(face_images, min_hits=None, max_distance=None):
    """If these faces already match someone enrolled, return that person dict.

    Uses a stricter distance than live recognize so a different person is not
    blocked just because LBPH guessed the nearest enrolled label.
    """
    recognizer = load_recognizer()
    if recognizer is None or not face_images:
        return None

    limit = DUPLICATE_THRESHOLD if max_distance is None else max_distance
    # Need a clear majority of probe faces, not just a couple of lucky hits.
    needed = max(3, (len(face_images) + 1) // 2) if min_hits is None else min_hits
    needed = min(needed, len(face_images))

    votes = {}
    score_sums = {}
    for face in face_images:
        label, distance = identify(recognizer, face, threshold=limit)
        if label is None:
            continue
        votes[label] = votes.get(label, 0) + 1
        score_sums[label] = score_sums.get(label, 0.0) + float(distance)

    if not votes:
        return None

    best_id, hits = max(votes.items(), key=lambda item: item[1])
    if hits < needed:
        return None
    # Average distance of the winning votes must also look like a real match.
    avg = score_sums[best_id] / hits
    if avg > limit:
        return None
    return db.get_person(best_id)
