import shutil

import db
import enroll
import faces
import recognize


def _list_people():
    people = db.list_people()
    if not people:
        print("No one is enrolled.")
        return
    for person in people:
        samples = list((db.FACES / str(person["id"])).glob("*.jpg"))
        print(
            f"{person['name']}  |  {person['roll_number']}  |  {person['branch']}  |  {len(samples)} photos"
        )


def _remove_person():
    roll_number = input("Roll number to remove: ").strip()
    person = db.get_by_roll(roll_number)
    if person is None:
        print("No one with that roll number.")
        return
    db.delete_person(person["id"])
    folder = db.FACES / str(person["id"])
    if folder.exists():
        shutil.rmtree(folder)
    trained = faces.train()
    print(f"Removed {person['name']}. Model now uses {trained} photos.")


def main():
    actions = {
        "1": ("Enroll a person", enroll.enroll),
        "2": ("Recognize from the camera", recognize.recognize),
        "3": ("List enrolled people", _list_people),
        "4": ("Remove a person", _remove_person),
    }
    while True:
        print()
        for key, (label, _) in actions.items():
            print(f"{key}. {label}")
        print("5. Quit")
        choice = input("> ").strip()
        if choice == "5":
            return
        action = actions.get(choice)
        if action is None:
            print("Choose 1 to 5.")
            continue
        try:
            action[1]()
        except ValueError as error:
            print(error)
        except KeyboardInterrupt:
            print("\nStopped.")


if __name__ == "__main__":
    main()
