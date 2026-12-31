import argparse
from pathlib import Path
import uvicorn
import acquirium_gui.server as server
from acquirium_gui.server import create_web_app

# Reads the command line; main() applies it
def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        prog="python -m acquirium_gui",
        description="Serve the Acquirium GUI",
    )
    parser.add_argument("--address", metavar="URL",
        help="attach to an Acquirium server that is already running (any config is ignored)")
    parser.add_argument("--config", metavar="PATH",
        help="Acquirium TOML config, absolute or relative to the working directory (backend/); "
             "defaults to acquirium.toml there if it exists, otherwise Acquirium's built-in defaults")
    parser.add_argument("--site", metavar="PATH",
        help="site profile (TOML) with the places, names, alarm rules, notes and lab results of the plant, "
             "absolute or relative to the working directory; sites/example.toml shows the form")
    parser.add_argument("--host", default="127.0.0.1", help="interface to listen on (default: %(default)s)")
    parser.add_argument("--port", type=int, default=8008, help="port to listen on (default: %(default)s)")
    parser.add_argument("--dist", type=Path, metavar="PATH",
        help="folder with the built frontend (default: the web/ folder inside the acquirium_gui package)")
    return parser.parse_args(argv)

def main(argv=None):
    args = parse_args(argv)
    server.startup_options = server.StartupOptions(address=args.address, config=args.config, site=args.site)
    web = create_web_app(args.dist or server.DEFAULT_DIST)
    uvicorn.run(web, host=args.host, port=args.port)

if __name__ == "__main__":
    main()
