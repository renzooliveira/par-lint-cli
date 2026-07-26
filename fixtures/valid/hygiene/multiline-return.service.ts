export class MultilineReturnService {
  allows(byRule: boolean, byCategory: boolean, bySeverity: boolean) {
    return byRule
      && byCategory
      && bySeverity;
  }

  denies(byRule: boolean, byCategory: boolean) {
    return byRule
      || byCategory;
  }
}
