import shutil

import cv2

import db
import faces


def _ask(prompt):
    value = input(prompt).strip()
    if not value:
        raise ValueError("This field cannot be empty.")
    return value


def _discard(person_id):
    """Undo a partial enrollment: remove the database row and any saved photos."""
    db.delete_person(person_id)
    folder = db.FACES / str(person_id)
    if folder.exists():
        shutil.rmtree(folder)


def enroll():
    name = _ask("Name: ")
    roll_number = _ask("Roll number: ")
    branch = _ask("Branch: ")
    if db.get_by_roll(roll_number):
        print(f"{roll_number} is already enrolled. Remove that person first to redo it.")
        return

    person_id = db.add_person(name, roll_number, branch)
    camera = faces.open_camera()
    if not camera.isOpened():
        db.delete_person(person_id)
        print("No camera found.")
        return

    print("Look at the camera and move your head a little. Press Esc to cancel.")
    count = 0
    frame_gap = 0
    try:
        while count < faces.SAMPLES_PER_PERSON:
            ok, frame = camera.read()
            if not ok:
                print("Camera stopped sending frames.")
                break
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            found = faces.detect_faces(gray)
            for (x, y, w, h) in found:
                cv2.rectangle(frame, (x, y), (x + w, y + h), (0, 220, 0), 2)
            cv2.putText(
                frame,
                f"Capturing {count}/{faces.SAMPLES_PER_PERSON}  Esc cancels",
                (10, 30),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.7,
                (255, 255, 255),
                2,
            )
            cv2.imshow("Enroll", frame)
            if len(found) == 1 and frame_gap <= 0:
                faces.save_sample(person_id, faces.crop_face(gray, found[0]), count)
                count += 1
                frame_gap = 4
            else:
                frame_gap = max(0, frame_gap - 1)
            if cv2.waitKey(1) & 0xFF == 27:
                break
    except BaseException:
        # Ctrl+C (KeyboardInterrupt is not an Exception subclass) or any crash
        # mid-capture: roll back so no half-enrolled person is left behind.
        _discard(person_id)
        raise
    finally:
        camera.release()
        cv2.destroyAllWindows()

    if count < 10:
        _discard(person_id)
        print("Enrollment cancelled. At least 10 face photos are required.")
        return

    trained = faces.train()
    print(f"Enrolled {name} ({roll_number}, {branch}). Model trained on {trained} photos.")
