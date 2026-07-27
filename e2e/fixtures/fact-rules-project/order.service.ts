// One file that makes both fact rules speak: law-of-demeter finds a deep chain,
// primitive-obsession abstains because an untyped parameter is what would
// decide its verdict.
export class OrderService {
  city(order: any): string {
    return order.customer.address.city;
  }

  build(a: string, b: number, c: boolean, d) {
    return [a, b, c, d];
  }
}
