import cv2

import attendance
import db
import faces
import smoothing


def _draw_details(frame, x, y, lines, color):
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


def recognize():
    recognizer = faces.load_recognizer()
    if recognizer is None:
        print("Nobody is enrolled yet. Choose Enroll first.")
        return

    camera = faces.open_camera()
    if not camera.isOpened():
        print("No camera found.")
        return

    print("Recognition is running. Press Q to stop.")
    smoother = smoothing.LabelSmoother()
    try:
        while True:
            ok, frame = camera.read()
            if not ok:
                print("Camera stopped sending frames.")
                break
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            detections = [
                (box, faces.identify(recognizer, faces.crop_face(gray, box))[0])
                for box in faces.detect_faces(gray)
            ]
            for box, person_id, confirmed in smoother.update(detections):
                x, y, w, h = box
                person = db.get_person(person_id) if person_id is not None else None
                if person is not None and confirmed and attendance.mark(person):
                    print(f"Marked present: {person['name']} ({person['roll_number']})")
                if person is None:
                    color = (0, 0, 220)
                    lines = ["Unknown"]
                else:
                    color = (0, 200, 0)
                    lines = [
                        person["name"],
                        person["roll_number"],
                        person["branch"],
                    ]
                cv2.rectangle(frame, (x, y), (x + w, y + h), color, 2)
                _draw_details(frame, x, y, lines, color)
            cv2.imshow("Face recognition", frame)
            if cv2.waitKey(1) & 0xFF in (ord("q"), ord("Q")):
                break
    finally:
        camera.release()
        cv2.destroyAllWindows()
