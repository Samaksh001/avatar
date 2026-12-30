type VisitOrder = { order_created?: number | boolean | null; order_said?: number | null };
/** What a visit brought. He may have said yes while no order of that shop is in the app: that is not an order. */
export const visitOrderWord = (v: VisitOrder): 'Order' | 'Said yes, no order found' | 'No order' => (v.order_created ? 'Order' : v.order_said ? 'Said yes, no order found' : 'No order');
