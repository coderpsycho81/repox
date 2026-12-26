from .rates import (
    DEFAULT_RATE,
    load,
)
from . import rates

if __name__ == "__main__":
    print(load(), DEFAULT_RATE, rates)
