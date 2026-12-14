"""Initialize a private mitmproxy configuration without listening or installing trust."""
from mitmproxy import ctx


def running():
    ctx.master.shutdown()
