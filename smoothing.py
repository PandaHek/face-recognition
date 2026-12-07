"""Temporal smoothing of recognition results.

A single frame can be misread (motion blur, a blink, a head turn), which makes
the on-screen label flicker between a name and "Unknown". LabelSmoother follows
each face across frames by its position and shows the label that won the
majority of its last few frames.
"""

from collections import Counter, deque

WINDOW = 7          # frames of history kept per face
MAX_MISSED = 5      # drop a track after this many frames without its face


class _Track:
    def __init__(self, center):
        self.center = center
        self.history = deque(maxlen=WINDOW)
        self.missed = 0


class LabelSmoother:
    def __init__(self):
        self.tracks = []

    def update(self, detections):
        """detections: list of (box, label) for one frame, label None = unknown.
        Returns a list of (box, smoothed_label, confirmed) in the same order;
        confirmed is True once a full WINDOW of frames agrees on a person."""
        unmatched = list(self.tracks)
        results = []
        for box, label in detections:
            x, y, w, h = box
            center = (x + w / 2, y + h / 2)
            track = self._nearest(unmatched, center, max_dist=w / 2)
            if track is None:
                track = _Track(center)
                self.tracks.append(track)
            else:
                unmatched.remove(track)
            track.center = center
            track.missed = 0
            track.history.append(label)
            smoothed = majority(track.history)
            confirmed = smoothed is not None and len(track.history) == WINDOW
            results.append((box, smoothed, confirmed))

        for track in unmatched:
            track.missed += 1
        self.tracks = [t for t in self.tracks if t.missed <= MAX_MISSED]
        return results

    @staticmethod
    def _nearest(tracks, center, max_dist):
        best, best_dist = None, max_dist
        for track in tracks:
            dist = ((track.center[0] - center[0]) ** 2 + (track.center[1] - center[1]) ** 2) ** 0.5
            if dist <= best_dist:
                best, best_dist = track, dist
        return best


def majority(history):
    """Label seen in more than half of the frames so far, else None (Unknown).

    Requiring a strict majority (not just the most common label) means one
    lucky frame can't put a wrong name on screen: a stranger stays Unknown
    unless the same wrong label wins most frames.
    """
    label, votes = Counter(history).most_common(1)[0]
    return label if votes * 2 > len(history) else None
