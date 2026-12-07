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
# CLAHE (Contrast Limited Adaptive Histogram Equalization) equalizes each 8x8
# tile separately, so a shadow on one side of the face is corrected locally
# instead of being averaged into one global histogram like equalizeHist does.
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


def next_sample_index(person_id):
    folder = db.FACES / str(person_id)
    if not folder.exists():
        return 0
    return len(list(folder.glob("*.jpg")))


def sample_count(person_id):
    return next_sample_index(person_id)


def largest_face(gray):
    boxes = detect_faces(gray)
    if len(boxes) == 0:
        return None
    return max(boxes, key=lambda box: box[2] * box[3])


def face_from_bgr(image):
    """Crop and normalize the largest face in a BGR image. Returns None if none."""
    if image is None or image.size == 0:
        return None
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    box = largest_face(gray)
    if box is None:
        return None
    return crop_face(gray, box)


def decode_image_bytes(data):
    array = np.frombuffer(data, dtype=np.uint8)
    return cv2.imdecode(array, cv2.IMREAD_COLOR)


def enroll_faces(person_id, faces_list):
    """Save a list of already-cropped face images and retrain. Returns sample count."""
    start = next_sample_index(person_id)
    for offset, face in enumerate(faces_list):
        save_sample(person_id, face, start + offset)
    return train()


def annotate_frame(frame, recognizer, smoother=None):
    """Detect faces, identify them, optionally smooth, draw labels.
    Returns (annotated_bgr, list of match dicts)."""
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    raw = []
    for box in detect_faces(gray):
        label, distance = identify(recognizer, crop_face(gray, box))
        raw.append((box, label, distance))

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
        x, y, w, h = box
        person = db.get_person(person_id) if person_id is not None else None
        if person is None:
            color = (0, 0, 220)
            lines = ["Unknown"]
            matches.append(
                {
                    "name": None,
                    "roll_number": None,
                    "branch": None,
                    "distance": float(distance),
                    "confirmed": False,
                }
            )
        else:
            color = (0, 200, 0)
            lines = [person["name"], person["roll_number"], person["branch"]]
            matches.append(
                {
                    "name": person["name"],
                    "roll_number": person["roll_number"],
                    "branch": person["branch"],
                    "distance": float(distance),
                    "confirmed": bool(confirmed),
                    "id": person["id"],
                }
            )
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
