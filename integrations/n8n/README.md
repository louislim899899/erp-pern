# Powerlight invoice extraction workflow

`powerlight-invoice-extraction.json` is a separate n8n workflow derived from the existing AI Invoice Processing workflow. It accepts a single multipart file in `invoice_file` and returns the normalized extraction as JSON. Unsupported files and invalid extraction responses fail the execution. It does not create invoices or email reviewers. Powerlight owns retries and the review process.

Import the workflow into the same n8n instance as the original. Select the existing MiniMax credential in **Extract Structured Invoice** if it does not resolve after import. Create or select a Header Auth credential on **Powerlight invoice request** with header name `X-Powerlight-Token` and a long random secret. Configure the same secret as `INVOICE_EXTRACTION_TOKEN` in the ERP environment. Publish the workflow and set `INVOICE_EXTRACTION_URL` to its production webhook URL. Keep the secret outside workflow exports. The OCR service must be reachable from n8n as `ocr-service:8000`.

The OCR and model requests have separate 120-second and 180-second limits. The ERP worker's timeout must cover both and any infrastructure overhead. Restrict access to the webhook to the ERP host. The workflow sends invoice images and OCR text to the configured MiniMax service when processing an invoice.
