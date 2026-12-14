"""Standalone website preview; the release contains no native renderer."""
import argparse
from pathlib import Path
from site_server import run


def main():
    parser=argparse.ArgumentParser(description='TradingView Lite website and local TWSE quote relay')
    parser.add_argument('--port',type=int,default=8765)
    parser.add_argument('--no-browser',action='store_true')
    parser.add_argument('--dry-run',action='store_true')
    args=parser.parse_args()
    if args.dry_run:
        print('Static frontend: '+str(Path(__file__).resolve().parents[1]/'web'))
        print('Local relay and preview: http://127.0.0.1:'+str(args.port))
        return 0
    return run(args.port,args.no_browser)


if __name__=='__main__':
    raise SystemExit(main())
