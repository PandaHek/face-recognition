"""Start the local missing-person CCTV search webpage."""

import socket

from web.app import main


def _lan_ip():
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        sock.close()
        return ip
    except OSError:
        return None


if __name__ == "__main__":
    print("This PC:  http://127.0.0.1:5000")
    lan = _lan_ip()
    if lan:
        print(f"Same Wi-Fi:  http://{lan}:5000")
    main()
