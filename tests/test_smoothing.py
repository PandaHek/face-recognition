import pytest

import smoothing
from smoothing import LabelSmoother, majority

BOX = (100, 100, 80, 80)


def feed(smoother, labels, box=BOX):
    return [smoother.update([(box, label)])[0] for label in labels]


@pytest.mark.parametrize("history, expected", [
    ([1], 1),
    ([1, 1, None], 1),
    ([1, None], None),             # tie is not a majority
    ([1, 2, None], None),          # plurality but not majority
    ([None, None, 1], None),
    ([2, 2, 2, 1, 1], 2),
])
def test_majority(history, expected):
    assert majority(history) == expected


def test_single_bad_frame_does_not_flicker():
    results = feed(LabelSmoother(), [1, 1, 1, 1, None, 1, 1])
    assert [label for _, label, _ in results] == [1] * 7


def test_stranger_stays_unknown_despite_one_wrong_match():
    results = feed(LabelSmoother(), [None, None, 1, None, None])
    assert all(label is None for _, label, _ in results)


def test_confirmed_only_after_full_window():
    results = feed(LabelSmoother(), [1] * smoothing.WINDOW)
    assert [c for _, _, c in results] == [False] * (smoothing.WINDOW - 1) + [True]


def test_unknown_is_never_confirmed():
    results = feed(LabelSmoother(), [None] * (smoothing.WINDOW + 2))
    assert not any(c for _, _, c in results)


def test_old_frames_slide_out_of_window():
    labels = [1] * smoothing.WINDOW + [2] * smoothing.WINDOW
    assert feed(LabelSmoother(), labels)[-1][1] == 2


def test_two_faces_tracked_independently():
    s = LabelSmoother()
    left, right = (50, 100, 80, 80), (400, 100, 80, 80)
    for _ in range(5):
        out = s.update([(left, 1), (right, 2)])
    assert [label for _, label, _ in out] == [1, 2]
    assert len(s.tracks) == 2


def test_small_movement_keeps_same_track():
    s = LabelSmoother()
    for dx in range(0, 30, 5):
        s.update([((100 + dx, 100, 80, 80), 1)])
    assert len(s.tracks) == 1


def test_lost_face_track_is_dropped():
    s = LabelSmoother()
    s.update([(BOX, 1)])
    for _ in range(smoothing.MAX_MISSED + 1):
        s.update([])
    assert s.tracks == []
