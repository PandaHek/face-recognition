"""Shared fixtures: isolated data folder, sample faces and a fake webcam.

The app talks to a real webcam and opens OpenCV windows, so the tests swap
those for fakes. Face images come from scikit-image's bundled public-domain
samples (the NASA astronaut portrait), so no downloads are needed.
"""

import sys
from pathlib import Path

import cv2
import numpy as np
import pytest
from skimage import data

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import db  # noqa: E402
import faces  # noqa: E402


@pytest.fixture(autouse=True)
def isolated_data(tmp_path, monkeypatch):
    """Point every data path at a temp folder so tests never touch ./data."""
    data_dir = tmp_path / "data"
    monkeypatch.setattr(db, "DATA", data_dir)
    monkeypatch.setattr(db, "FACES", data_dir / "faces")
    monkeypatch.setattr(db, "MODEL", data_dir / "model.yml")
    monkeypatch.setattr(db, "DB_PATH", data_dir / "people.db")
    return data_dir


@pytest.fixture(autouse=True)
def no_gui(monkeypatch):
    """Disable OpenCV windows; waitKey returns 'no key pressed'."""
    monkeypatch.setattr(cv2, "imshow", lambda *a, **k: None)
    monkeypatch.setattr(cv2, "destroyAllWindows", lambda *a, **k: None)
    monkeypatch.setattr(cv2, "waitKey", lambda *a, **k: -1)


def augment(face, seed):
    """Small rotation/scale/brightness change, like a head moving on camera."""
    rng = np.random.default_rng(seed)
    h, w = face.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), rng.uniform(-8, 8), rng.uniform(0.95, 1.05))
    out = cv2.warpAffine(face, m, (w, h), borderMode=cv2.BORDER_REFLECT)
    return cv2.convertScaleAbs(out, alpha=rng.uniform(0.8, 1.2), beta=rng.uniform(-20, 20))


@pytest.fixture(scope="session")
def astronaut_bgr():
    return cv2.cvtColor(data.astronaut(), cv2.COLOR_RGB2BGR)


@pytest.fixture(scope="session")
def astronaut_face():
    gray = cv2.cvtColor(data.astronaut(), cv2.COLOR_RGB2GRAY)
    return faces.crop_face(gray, faces.detect_faces(gray)[0])


@pytest.fixture(scope="session")
def cameraman_face():
    # The cameraman's face is too small for the Haar cascade, so crop by hand.
    return faces.crop_face(data.camera(), (180, 40, 120, 120))


class FakeCamera:
    """Stands in for cv2.VideoCapture. Plays `frames`, then reports failure
    (like an unplugged webcam). `raise_after` simulates Ctrl+C mid-stream."""

    def __init__(self, frames, opened=True, raise_after=None):
        self.frames = list(frames)
        self.opened = opened
        self.raise_after = raise_after
        self.reads = 0
        self.released = False

    def isOpened(self):
        return self.opened

    def read(self):
        if self.raise_after is not None and self.reads >= self.raise_after:
            raise KeyboardInterrupt
        if self.reads >= len(self.frames):
            return False, None
        frame = self.frames[self.reads]
        self.reads += 1
        return True, frame

    def release(self):
        self.released = True


@pytest.fixture
def fake_camera(monkeypatch):
    """Call fake_camera(frames, ...) to make faces.open_camera() return it."""
    holder = {}

    def install(frames, **kwargs):
        cam = FakeCamera(frames, **kwargs)
        holder["cam"] = cam
        monkeypatch.setattr(faces, "open_camera", lambda: cam)
        return cam

    return install


@pytest.fixture
def answers(monkeypatch):
    """Feed answers to input() prompts in order."""

    def install(*values):
        it = iter(values)
        monkeypatch.setattr("builtins.input", lambda prompt="": next(it))

    return install


@pytest.fixture
def face_frames(astronaut_bgr):
    """Webcam frames with one detectable face, slightly varied each frame."""
    return [augment(astronaut_bgr, i) for i in range(200)]
