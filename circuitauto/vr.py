"""Liaison sécurisée pour le casque VR : WebXR exige HTTPS hors de « localhost ».

Un second serveur (même application) écoute en HTTPS sur toutes les adresses du PC, avec un certificat auto-signé créé au
premier lancement (openssl fourni par Git for Windows) dans .cert/ ; le casque demande une fois d'accepter l'avertissement.
Le PC, lui, garde http://localhost:5072. Comme pour les autres applications du poste, l'accès est celui du réseau local.
"""
import ipaddress
import re
import socket
import subprocess
import threading
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
CERT = RACINE / ".cert"
PORT_VR = 5073
etat = {"actif": False, "port": PORT_VR, "adresses": []}


def adresses_reseau() -> list[str]:
    adresses = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            adresses.add(info[4][0])
    except socket.gaierror:
        pass
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))
            adresses.add(s.getsockname()[0])
    except OSError:
        pass
    return sorted(a for a in adresses if ipaddress.ip_address(a).is_private and not a.startswith("169.254."))


def _openssl() -> str | None:
    for candidat in ("openssl", r"C:\Program Files\Git\usr\bin\openssl.exe", r"C:\Program Files\Git\mingw64\bin\openssl.exe"):
        try:
            subprocess.run([candidat, "version"], capture_output=True, check=True)
            return candidat
        except (OSError, subprocess.CalledProcessError):
            continue
    return None


def certificat(adresses: list[str]):
    """(cert, clé) valables pour localhost et les adresses du PC ; refait si une adresse est nouvelle (les anciennes sont gardées)."""
    cle, cert, liste = CERT / "key.pem", CERT / "cert.pem", CERT / "adresses.txt"
    connues = set(liste.read_text().split()) if liste.exists() else set()
    if cle.exists() and cert.exists() and set(adresses) <= connues:
        return cert, cle
    exe = _openssl()
    if not exe:
        return None
    adresses = sorted(connues | set(adresses))
    CERT.mkdir(exist_ok=True)
    san = ",".join(["DNS:localhost", "IP:127.0.0.1", *(f"IP:{a}" for a in adresses)])
    subprocess.run([exe, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "825", "-keyout", str(cle), "-out", str(cert),
                    "-subj", "/CN=circuit-automobile", "-addext", f"subjectAltName={san}"], capture_output=True, check=True)
    liste.write_text("\n".join(adresses))
    print("Nouveau certificat créé dans .cert/ : le casque redemandera d'accepter l'avertissement.")
    return cert, cle


def demarrer(app) -> None:
    """Lance le serveur HTTPS du casque dans un fil ; sans openssl ou sans port libre, l'application continue sans lui."""
    from werkzeug.serving import make_server
    adresses = adresses_reseau()
    etat["adresses"] = adresses
    try:
        paire = certificat(adresses)
        if not paire:
            print("Casque VR : openssl introuvable (installez Git for Windows) ; la vue VR n'est possible que depuis ce PC.")
            return
        serveur = make_server("0.0.0.0", PORT_VR, app, threaded=True, ssl_context=(str(paire[0]), str(paire[1])))
    except (OSError, subprocess.CalledProcessError) as e:
        print(f"Casque VR : liaison sécurisée impossible ({e}).")
        return
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    etat["actif"] = True
    for a in adresses:
        print(f"Casque VR : https://{a}:{PORT_VR}/")
