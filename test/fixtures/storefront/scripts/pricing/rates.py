"""Rates. import not_a_module"""
import os

DEFAULT_RATE = 0.2


def load():
    return os.environ.get("TAX_RATE", DEFAULT_RATE)  # os.getenv("IGNORED")
