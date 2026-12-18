"""Circuit automobile : l'application web (serveur Flask local). La simulation tourne dans la page (static/js/moteur.js) ;
le serveur sert la page, le circuit, et enregistre les réglages des voitures.
"""
import sys
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
if str(RACINE) not in sys.path:
    sys.path.insert(0, str(RACINE))

from flask import Flask, jsonify, request, send_from_directory   # noqa: E402

from . import parametres, vr                                        # noqa: E402


def create_app(fenetre=None) -> Flask:
    app = Flask(__name__, static_folder=str(RACINE / "static"), static_url_path="/static")
    app.config["FENETRE"] = fenetre
    app.json.ensure_ascii = False

    @app.get("/")
    def accueil():
        reponse = send_from_directory(RACINE / "templates", "index.html")
        reponse.headers["Cache-Control"] = "no-store"
        return reponse

    @app.after_request
    def pas_de_cache(r):
        # Un seul utilisateur, en local : toujours la dernière version des scripts
        r.headers["Cache-Control"] = "no-store"
        return r

    @app.get("/api/parametres")
    def lire():
        return jsonify(parametres.lire())

    @app.put("/api/parametres")
    def ecrire():
        try:
            enregistres = parametres.ecrire(request.get_json(force=True, silent=True))
        except ValueError as e:
            return jsonify({"erreur": str(e)}), 400
        return jsonify(enregistres)

    @app.get("/api/vr")
    def liaison_vr():
        return jsonify(vr.etat)

    return app
