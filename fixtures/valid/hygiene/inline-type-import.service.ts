import { Injectable, type Provider } from '@angular/core';

@Injectable()
export class InlineTypeImportService {
  provider(): Provider {
    return { provide: InlineTypeImportService, useClass: InlineTypeImportService };
  }
}
