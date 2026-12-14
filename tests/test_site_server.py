import json
from pathlib import Path
import sys
import threading
import unittest
from urllib.request import Request,urlopen
from urllib.error import HTTPError

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'src'))
from site_server import create_server,parse_symbols


class SiteTests(unittest.TestCase):
    def test_batch_limits_and_no_arbitrary_upstream(self):
        self.assertEqual(parse_symbols('2330,2317,2330'),['2330','2317'])
        for value in ('','2330,https://evil.example','2330/../../secret',','.join(str(1000+i) for i in range(22))):
            with self.assertRaises(ValueError):parse_symbols(value)

    def test_static_assets_and_origin_guard(self):
        server=create_server(0)
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        base='http://127.0.0.1:'+str(server.server_port)
        try:
            with urlopen(base+'/') as response:self.assertIn(b'id="chart"',response.read())
            with urlopen(base+'/app.mjs') as response:self.assertEqual(response.headers.get_content_type(),'text/javascript')
            with urlopen(base+'/api/health') as response:self.assertEqual(json.load(response)['app'],'tradingview-lite-data-v1')
            request=Request(base+'/api/quotes?symbols=2330',headers={'Origin':'https://wrong.example'})
            with self.assertRaises(HTTPError) as result:urlopen(request)
            self.assertEqual(result.exception.code,403)
            with self.assertRaises(HTTPError):urlopen(base+'/vendor/')
        finally:server.shutdown();server.server_close()


if __name__=='__main__':unittest.main()
