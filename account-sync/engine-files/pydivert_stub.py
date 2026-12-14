"""Stand-in without WinDivert: transparent mode is not included. Names resolve (mitmproxy reads them when it
loads); using anything raises."""


class _Unavailable:
    def __getattr__(self, name):
        return _Unavailable()

    def __call__(self, *args, **kwargs):
        raise RuntimeError("Transparent mode (WinDivert) is not included in this engine.")

    def __or__(self, other):
        return self

    __ror__ = __or__


def __getattr__(name):
    return _Unavailable()
