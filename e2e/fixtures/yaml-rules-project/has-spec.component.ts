import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-has-spec',
  template: '<p>has spec here</p>',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HasSpecComponent {}
