import cv2
import numpy as np

import db

FACE_SIZE = (200, 200)
# LBPH predict() returns a distance. Lower means a closer match.
MATCH_THRESHOLD = 70
SAMPLES_PER_PERSON = 25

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


def detect_faces(gray):
    return _cascade.detectMultiScale(
        gray, scaleFactor=1.1, minNeighbors=5, minSize=(80, 80)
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
        for path in sorted(folder.glob("*.jpg")):
            image = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
            if image is None:
                continue
            samples.append(cv2.resize(image, FACE_SIZE))
            labels.append(person_id)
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


def identify(recognizer, face):
    label, distance = recognizer.predict(face)
    if distance > MATCH_THRESHOLD:
        return None, distance
    return label, distance
