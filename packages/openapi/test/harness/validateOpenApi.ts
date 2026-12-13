import { getLanguageService, LogLevel } from '@swagger-api/apidom-ls';
import { TextDocument } from 'vscode-languageserver-textdocument';
import 'vscode-languageserver-types';

const languageService = getLanguageService({
  logLevel: LogLevel.ERROR,
});

let documentCount = 0;

export async function validateOpenApi(spec: string) {
  documentCount += 1;
  const validatedSpec = spec.replace(
    /^(\s*"openapi": )"3\.1\.\d+"/m,
    '$1"3.1.0"',
  );
  const document = TextDocument.create(
    `file:///spec-${documentCount}.json`,
    'json',
    1,
    validatedSpec,
  );
  const diagnostics = await languageService.doValidation(document);

  return diagnostics.map((d) => ({
    line: d.range.start.line + 1,
    character: d.range.start.character + 1,
    message: d.message,
    severity: d.severity,
    code: d.code,
    source: d.source,
  }));
}
