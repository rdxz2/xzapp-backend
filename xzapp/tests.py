import logging

from django.test import TestCase

from .logging import log_external_api
from .models import ExternalApiLog


class ExternalApiLogTests(TestCase):
    def test_log_external_api_persists_success_and_error_rows(self):
        logger = logging.getLogger('xzapp.test')

        with self.assertLogs('xzapp.test', level='INFO') as logs:
            ok_row = log_external_api(
                logger,
                method='POST',
                endpoint='https://example.com/v1/run',
                status=200,
                input_bytes=120,
                output_bytes=340,
                latency_ms=42,
                request_body={'prompt': 'hello'},
                response_body={'result': 'world'},
                metadata={'input_tokens': 10, 'output_tokens': 20},
            )
            err_row = log_external_api(
                logger,
                method='GET',
                endpoint='https://example.com/v1/fail',
                input_bytes=0,
                output_bytes=0,
                latency_ms=1000,
                error='Timeout',
            )

        self.assertEqual(len(logs.output), 2)
        self.assertEqual(ExternalApiLog.objects.count(), 2)

        ok_row.refresh_from_db()
        self.assertEqual(ok_row.caller, 'xzapp.test')
        self.assertEqual(ok_row.method, 'POST')
        self.assertEqual(ok_row.endpoint, 'https://example.com/v1/run')
        self.assertEqual(ok_row.status, 200)
        self.assertEqual(ok_row.error, '')
        self.assertEqual((ok_row.input_bytes, ok_row.output_bytes, ok_row.latency_ms), (120, 340, 42))
        self.assertEqual(ok_row.request_body, {'prompt': 'hello'})
        self.assertEqual(ok_row.response_body, {'result': 'world'})
        self.assertEqual(ok_row.metadata, {'input_tokens': 10, 'output_tokens': 20})

        err_row.refresh_from_db()
        self.assertIsNone(err_row.status)
        self.assertEqual(err_row.error, 'Timeout')
        self.assertIsNone(err_row.request_body)
        self.assertIsNone(err_row.response_body)
        self.assertIsNone(err_row.metadata)
