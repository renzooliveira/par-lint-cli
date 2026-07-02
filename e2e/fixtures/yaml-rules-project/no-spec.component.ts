import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-no-spec',
  template: '<p>no spec here</p>',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NoSpecComponent {}
