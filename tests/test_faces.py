import cv2
import numpy as np
import pytest

import db
import faces
from conftest import augment


# ---------- detection ----------

def test_detects_single_face(astronaut_bgr):
    gray = cv2.cvtColor(astronaut_bgr, cv2.COLOR_BGR2GRAY)
    assert len(faces.detect_faces(gray)) == 1


def test_detects_two_faces_side_by_side(astronaut_bgr):
    gray = cv2.cvtColor(astronaut_bgr, cv2.COLOR_BGR2GRAY)
    assert len(faces.detect_faces(np.hstack([gray, gray]))) == 2


@pytest.mark.parametrize("value", [0, 255])
def test_no_face_in_blank_frame(value):
    assert len(faces.detect_faces(np.full((480, 640), value, np.uint8))) == 0


def test_no_face_in_random_noise():
    noise = np.random.default_rng(1).integers(0, 256, (480, 640), dtype=np.uint8)
    assert len(faces.detect_faces(noise)) == 0


def test_faces_smaller_than_min_size_are_ignored(astronaut_bgr):
    # minSize=(80, 80): a face roughly 25 px wide must be skipped.
    gray = cv2.cvtColor(cv2.resize(astronaut_bgr, (128, 128)), cv2.COLOR_BGR2GRAY)
    assert len(faces.detect_faces(gray)) == 0


# ---------- preprocessing ----------

def test_crop_face_resizes_and_normalizes(astronaut_bgr):
    gray = cv2.cvtColor(astronaut_bgr, cv2.COLOR_BGR2GRAY)
    face = faces.crop_face(gray, (10, 10, 57, 91))
    assert face.shape == faces.FACE_SIZE[::-1]
    assert face.dtype == np.uint8
    resized = cv2.resize(gray[10:101, 10:67], faces.FACE_SIZE)
    assert np.array_equal(face, faces.normalize(resized))


def test_clahe_evens_out_one_sided_shadow(astronaut_face):
    """CLAHE works per tile, so a shadowed half is brightened locally; global
    equalizeHist leaves a much bigger left/right brightness gap."""
    shade = np.tile(np.linspace(0.35, 1.0, 200), (200, 1))
    shadowed = (astronaut_face * shade).astype(np.uint8)

    def gap(img):
        return abs(float(img[:, :100].mean()) - float(img[:, 100:].mean()))

    assert gap(faces.normalize(shadowed)) < gap(cv2.equalizeHist(shadowed))


def test_save_sample_writes_numbered_jpg(astronaut_face):
    faces.save_sample(7, astronaut_face, 3)
    assert (db.FACES / "7" / "03.jpg").exists()


def test_face_from_bgr_returns_normalized_crop(astronaut_bgr):
    face = faces.face_from_bgr(astronaut_bgr)
    assert face is not None
    assert face.shape == faces.FACE_SIZE[::-1]


def test_face_from_bgr_returns_none_without_a_face():
    blank = np.full((240, 320, 3), 200, np.uint8)
    assert faces.face_from_bgr(blank) is None


def test_enroll_faces_saves_multiple_samples_and_trains(astronaut_face):
    person_id = db.add_person("Gallery User", "G1", "CSE")
    samples = [faces.normalize(augment(astronaut_face, i)) for i in range(6)]
    trained = faces.enroll_faces(person_id, samples)
    assert trained == 6
    assert faces.sample_count(person_id) == 6
    assert faces.load_recognizer() is not None


def test_pad_faces_duplicates_few_photos_up_to_quota(astronaut_face):
    few = [faces.normalize(augment(astronaut_face, i)) for i in range(3)]
    padded = faces.pad_faces(few, target=25)
    assert len(padded) == 25
    assert all(face.shape == faces.FACE_SIZE[::-1] for face in padded)


def test_pad_faces_never_adds_exact_copies(astronaut_face):
    few = [faces.normalize(augment(astronaut_face, i)) for i in range(3)]
    padded = faces.pad_faces(few, target=25)
    assert padded[:3] == few or all(np.array_equal(a, b) for a, b in zip(padded[:3], few))
    digests = {p.tobytes() for p in padded}
    assert len(digests) == 25  # every sample is distinct


def test_train_skips_duplicate_files(astronaut_face):
    face = faces.normalize(augment(astronaut_face, 1))
    for i in range(5):
        faces.save_sample(1, face, i)  # five identical files
    faces.save_sample(1, faces.normalize(augment(astronaut_face, 2)), 5)
    assert faces.train() == 2


def test_train_caps_samples_per_person(astronaut_face, cameraman_face, monkeypatch):
    monkeypatch.setattr(faces, "MAX_TRAIN_SAMPLES", 10)
    for i in range(40):
        faces.save_sample(1, faces.normalize(augment(astronaut_face, i)), i)
    for i in range(8):
        faces.save_sample(2, faces.normalize(augment(cameraman_face, i)), i)
    assert faces.train() == 10 + 8


def test_sample_paths_sort_numerically(astronaut_face):
    for i in (2, 11, 100, 9):
        faces.save_sample(1, astronaut_face, i)
    names = [p.name for p in faces.sample_paths(db.FACES / "1")]
    assert names == ["02.jpg", "09.jpg", "11.jpg", "100.jpg"]


def test_next_sample_index_never_overwrites_after_a_gap(astronaut_face):
    for i in range(3):
        faces.save_sample(1, astronaut_face, i)
    (db.FACES / "1" / "00.jpg").unlink()  # gap at the start
    assert faces.sample_count(1) == 2
    assert faces.next_sample_index(1) == 3


def test_find_existing_person_blocks_duplicate_face(astronaut_face, cameraman_face):
    person_id = db.add_person("Astronaut", "A1", "CSE")
    for i in range(20):
        faces.save_sample(person_id, faces.normalize(augment(astronaut_face, i)), i)
    faces.train()
    probes = [faces.normalize(augment(astronaut_face, 900 + i)) for i in range(4)]
    found = faces.find_existing_person(probes, min_hits=2)
    assert found is not None
    assert found["roll_number"] == "A1"
    stranger = [faces.normalize(augment(cameraman_face, i)) for i in range(4)]
    assert faces.find_existing_person(stranger, min_hits=2) is None


# ---------- training ----------

def test_train_with_no_data_returns_zero():
    assert faces.train() == 0
    assert faces.load_recognizer() is None


def test_train_counts_samples_and_writes_model(astronaut_face):
    for i in range(12):
        faces.save_sample(1, augment(astronaut_face, i), i)
    assert faces.train() == 12
    assert db.MODEL.exists()
    assert faces.load_recognizer() is not None


def test_train_skips_unreadable_images(astronaut_face):
    for i in range(10):
        faces.save_sample(1, augment(astronaut_face, i), i)
    (db.FACES / "1" / "99.jpg").write_bytes(b"not an image")
    assert faces.train() == 10


def test_train_deletes_stale_model_when_all_samples_gone(astronaut_face):
    faces.save_sample(1, astronaut_face, 0)
    faces.train()
    assert db.MODEL.exists()
    (db.FACES / "1" / "00.jpg").unlink()
    assert faces.train() == 0
    assert not db.MODEL.exists()


def test_train_ignores_non_numeric_folder(astronaut_face):
    """A stray folder (e.g. 'backup') inside data/faces should not break training."""
    faces.save_sample(1, astronaut_face, 0)
    (db.FACES / "backup").mkdir()
    assert faces.train() == 1


# ---------- identification ----------

@pytest.fixture
def two_person_model(astronaut_face, cameraman_face):
    for i in range(25):
        faces.save_sample(1, faces.normalize(augment(astronaut_face, i)), i)
        faces.save_sample(2, faces.normalize(augment(cameraman_face, i)), i)
    faces.train()
    return faces.load_recognizer()


def test_identifies_each_enrolled_person(two_person_model, astronaut_face, cameraman_face):
    a = faces.normalize(augment(astronaut_face, 1000))
    c = faces.normalize(augment(cameraman_face, 1000))
    assert faces.identify(two_person_model, a)[0] == 1
    assert faces.identify(two_person_model, c)[0] == 2


def test_unknown_input_is_rejected(two_person_model):
    cat = cv2.cvtColor(__import__("skimage").data.chelsea(), cv2.COLOR_RGB2GRAY)
    stranger = faces.crop_face(cat, (100, 20, 200, 200))
    label, distance = faces.identify(two_person_model, stranger)
    assert label is None
    assert distance > faces.MATCH_THRESHOLD


def test_threshold_boundary(monkeypatch, two_person_model, astronaut_face):
    face = faces.normalize(augment(astronaut_face, 1000))
    _, distance = faces.identify(two_person_model, face)
    monkeypatch.setattr(faces, "MATCH_THRESHOLD", distance)         # equal -> accepted
    assert faces.identify(two_person_model, face)[0] == 1
    monkeypatch.setattr(faces, "MATCH_THRESHOLD", distance - 0.01)  # just above -> rejected
    assert faces.identify(two_person_model, face)[0] is None
