"""Réglages des voitures et de la course : lecture, validation, enregistrement.

Le fichier donnees/parametres.json garde les valeurs choisies par le joueur : {"course": {...}, "voitures": {"1": {...}}}.
La liste des réglages (nom, unité, bornes, valeur par défaut) est static/parametres.json, lue aussi par la page.
"""
import json
import os
import tempfile
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
SCHEMA = RACINE / "static" / "parametres.json"
FICHIER = RACINE / "donnees" / "parametres.json"


def schema() -> list[dict]:
    return json.loads(SCHEMA.read_text(encoding="utf-8"))["parametres"]


def valeurs_par_defaut() -> dict:
    d = schema()
    return {
        "course": {p["cle"]: p["defaut"] for p in d if p.get("portee") == "course"},
        "voitures": {"1": {p["cle"]: p["defaut"] for p in d if p.get("portee") != "course"}},
    }


def _valider(bloc: dict, definitions: list[dict], defauts: dict) -> dict:
    """Valeurs du bloc, complétées par les valeurs par défaut ; une valeur hors bornes est une erreur."""
    sortie = {}
    for p in definitions:
        cle = p["cle"]
        v = bloc.get(cle, defauts[cle])
        if p.get("type") == "choix":
            if v not in p["choix"]:
                raise ValueError(f"« {p['libelle']} » : valeur inconnue ({v}).")
        else:
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise ValueError(f"« {p['libelle']} » : un nombre est attendu.")
            if not (p["min"] <= v <= p["max"]):
                raise ValueError(f"« {p['libelle']} » doit être compris entre {p['min']} et {p['max']} {p['unite']}.".replace("  ", " "))
        sortie[cle] = v
    return sortie


def valider(donnees) -> dict:
    if not isinstance(donnees, dict):
        raise ValueError("Réglages illisibles.")
    defauts = valeurs_par_defaut()
    d = schema()
    course = _valider(donnees.get("course", {}), [p for p in d if p.get("portee") == "course"], defauts["course"])
    voitures = {}
    for num, bloc in (donnees.get("voitures") or defauts["voitures"]).items():
        voitures[str(num)] = _valider(bloc, [p for p in d if p.get("portee") != "course"], defauts["voitures"]["1"])
    return {"course": course, "voitures": voitures}


def lire() -> dict:
    """Réglages enregistrés ; ceux qui manquent (fichier absent ou ancien) reprennent leur valeur par défaut."""
    defauts = valeurs_par_defaut()
    try:
        brut = json.loads(FICHIER.read_text(encoding="utf-8"))
        defs = schema()
        course = {**defauts["course"], **{k: v for k, v in brut.get("course", {}).items() if k in defauts["course"]}}
        voitures = {}
        for num, bloc in brut.get("voitures", {}).items():
            voitures[str(num)] = {**defauts["voitures"]["1"], **{k: v for k, v in bloc.items() if k in defauts["voitures"]["1"]}}
        return valider({"course": course, "voitures": voitures or defauts["voitures"]})
    except (OSError, ValueError, AttributeError):
        return defauts


def ecrire(donnees) -> dict:
    propres = valider(donnees)
    FICHIER.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=FICHIER.parent, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(propres, f, ensure_ascii=False, indent=2)
    os.replace(tmp, FICHIER)
    return propres
