import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import deepseek_bridge as relay

SHA = 'a' * 40

def event(body='@deepseek Examine les frappes.', owner=relay.OWNER, issue=1):
    return {'action': 'created', 'repository': {'full_name': relay.REPO}, 'sender': {'login': owner},
            'issue': {'number': issue, 'state': 'open'}, 'comment': {'id': 42, 'body': body, 'user': {'login': owner}, 'author_association': 'OWNER'}}

class TestBridge(unittest.TestCase):
    def test_owner_only(self):
        self.assertEqual(relay.command(event(), relay.OWNER), (42, 'Examine les frappes.'))
        self.assertIsNone(relay.command(event(owner='stranger'), 'stranger'))
        self.assertIsNone(relay.command(event(issue=2), relay.OWNER))
        self.assertIsNone(relay.command(event('ordinary comment'), relay.OWNER))
        self.assertIsNone(relay.command(event('@deepseek ' + 'x'*4001), relay.OWNER))
    def test_pull_request_rejected(self):
        e = event(); e['issue']['pull_request'] = {}; self.assertIsNone(relay.command(e, relay.OWNER))
    def test_history(self):
        comments = [{'id': 1, 'user': {'login': 'stranger'}, 'body': 'malicious'},
                    {'id': 2, 'user': {'login': relay.OWNER}, 'author_association':'OWNER','body':'audit precedent'}]
        self.assertIn('audit precedent', relay.trusted_history(comments, 42))
        self.assertNotIn('malicious', relay.trusted_history(comments, 42))
        self.assertIsNotNone(relay.trusted_history([{'id': 43,'user':{'login':'stranger'},'body':'<!-- deepseek-request:42 -->'}],42))
        self.assertIsNone(relay.trusted_history([{'id': 43,'user':{'login':'github-actions[bot]'},'body':'<!-- deepseek-request:42 -->'}],42))
    def test_source_and_secret(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            for path in ('README.md', *relay.PATHS):
                f = root/path; f.parent.mkdir(parents=True, exist_ok=True); f.write_text('foo\nbar', encoding='utf-8')
            self.assertIn('0002 | bar', relay.source_text(root))
            (root/'server.mjs').write_text('ghp_'+'a'*30)
            with self.assertRaises(relay.SafeError): relay.source_text(root)
    def test_render(self):
        report = relay.render_report({'choices':[{'message':{'content':'@someone test'},'finish_reason':'length'}]}, 42, SHA)
        self.assertIn('deepseek-request:42', report); self.assertNotIn('@someone', report)
        self.assertIn('potentiellement incomplet', report)
    def test_complete_relay_mock(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d)/'event.json'; f.write_text(json.dumps(event()))
            calls = []
            def http(url, token, *, payload=None, github=False):
                calls.append((url,token,payload))
                if 'api.deepseek.com' in url:
                    return {'choices':[{'message':{'content':'Rapport de test'},'finish_reason':'stop'}]}
                return [] if payload is None else {'id': 99}
            env = {'GITHUB_EVENT_PATH':str(f), 'GITHUB_ACTOR':relay.OWNER, 'GITHUB_SHA':SHA,'GITHUB_TOKEN':'test-gh','DEEPSEEK_API_KEY':'test-ds'}
            with patch.dict(os.environ,env,clear=True),patch.object(relay,'json_http',side_effect=http),patch.object(relay,'source_text',return_value='PUBLIC CODE'):
                relay.main()
            self.assertEqual(len(calls), 3)
            self.assertEqual(calls[1][1], 'test-ds'); self.assertEqual(calls[2][1], 'test-gh')
            self.assertIn('PUBLIC CODE', calls[1][2]['messages'][1]['content'])
            self.assertEqual(calls[1][2]['thinking'], {'type':'disabled'})
            self.assertIn('Rapport de test', calls[2][2]['body'])
            self.assertNotIn('test-ds', calls[2][2]['body'])
    def test_dry_run_never_calls_deepseek(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d)/'event.json'; f.write_text(json.dumps(event('@deepseek --test-relay')))
            env = {'GITHUB_EVENT_PATH':str(f), 'GITHUB_ACTOR':relay.OWNER, 'GITHUB_SHA':SHA, 'GITHUB_TOKEN':'test-gh'}
            with patch.dict(os.environ,env,clear=True),patch.object(relay,'json_http',return_value={'id':99}) as http:
                relay.main()
            self.assertEqual(http.call_count,1)
            self.assertIn('api.github.com',http.call_args.args[0])
    def test_missing_secret_has_no_network(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d)/'event.json'; f.write_text(json.dumps(event()))
            with patch.dict(os.environ, {'GITHUB_EVENT_PATH':str(f),'GITHUB_ACTOR':relay.OWNER,'GITHUB_SHA':SHA},clear=True),patch.object(relay,'json_http') as http:
                with self.assertRaises(relay.SafeError): relay.main()
                http.assert_not_called()

if __name__ == '__main__': unittest.main()
