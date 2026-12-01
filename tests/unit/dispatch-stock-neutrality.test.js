const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Inventory = require('../../src/models/Inventory');
const DispatchOrder = require('../../src/models/DispatchOrder');
const Activity = require('../../src/models/Activity');
const Order = require('../../src/models/Order');
const service = require('../../src/modules/inventory-manager/inventory_manager.service');
const dispatchService = require('../../src/modules/inventory-manager/services/dispatch.service');

// Purchase-order dispatches and standalone dispatches must never mutate
// Inventory (the stock is outbound to a supplier or already reserved), while
// Buy-Only customer orders (`sourceOrderType: 'Order'`) deduct `available`
// when packed to `'ready'`, restore it on undo back to `'to-pack'`, and keep
// the parent customer Order status in sync.
describe('Dispatch stock neutrality and Buy-Only order sync', () => {
  let originalInventoryFind;
  let originalInventoryFindOneAndUpdate;
  let originalInventoryUpdateOne;
  let originalDispatchFindOne;
  let originalDispatchFindOneAndUpdate;
  let originalDispatchExists;
  let originalDispatchCreate;
  let originalActivityCreate;
  let originalOrderFindByIdAndUpdate;

  beforeEach(() => {
    originalInventoryFind = Inventory.find;
    originalInventoryFindOneAndUpdate = Inventory.findOneAndUpdate;
    originalInventoryUpdateOne = Inventory.updateOne;
    originalDispatchFindOne = DispatchOrder.findOne;
    originalDispatchFindOneAndUpdate = DispatchOrder.findOneAndUpdate;
    originalDispatchExists = DispatchOrder.exists;
    originalDispatchCreate = DispatchOrder.create;
    originalActivityCreate = Activity.create;
    originalOrderFindByIdAndUpdate = Order.findByIdAndUpdate;
  });

  afterEach(() => {
    Inventory.find = originalInventoryFind;
    Inventory.findOneAndUpdate = originalInventoryFindOneAndUpdate;
    Inventory.updateOne = originalInventoryUpdateOne;
    DispatchOrder.findOne = originalDispatchFindOne;
    DispatchOrder.findOneAndUpdate = originalDispatchFindOneAndUpdate;
    DispatchOrder.exists = originalDispatchExists;
    DispatchOrder.create = originalDispatchCreate;
    Activity.create = originalActivityCreate;
    Order.findByIdAndUpdate = originalOrderFindByIdAndUpdate;
  });

  it('PurchaseRequest and untyped dispatches perform no Inventory write', async () => {
    Inventory.findOneAndUpdate = () => { throw new Error('non-Order dispatch must never write Inventory'); };
    Inventory.updateOne = () => { throw new Error('non-Order dispatch must never write Inventory'); };
    Activity.create = async (docs) => docs;

    for (const sourceOrderType of [undefined, 'PurchaseRequest']) {
      const order = {
        _id: new mongoose.Types.ObjectId(),
        orderId: `ORD-NEUTRAL-${sourceOrderType || 'NONE'}`,
        sourceOrderType,
        status: 'to-pack',
        statusVersion: 0,
        items: [{ sku: 'SKU-1', name: 'Item 1', qty: 1, confirmed: true }],
      };
      DispatchOrder.findOne = () => ({ session: () => ({ lean: async () => order }) });
      DispatchOrder.findOneAndUpdate = async (_filter, update) => ({ ...order, ...update.$set, statusVersion: 1 });

      const updated = await service.updateOrder(
        order.orderId,
        { status: 'ready', courier: 'Courier', trackId: 'TRK-1', statusVersion: 0 },
        { role: 'INVENTORY', fullName: 'Ivy' },
      );
      assert.equal(updated.status, 'ready');
    }
  });

  it('Buy-Only Order dispatch deducts stock on ready, restores on undo, and syncs parent Order', async () => {
    const sourceOrderId = new mongoose.Types.ObjectId();
    const order = {
      _id: new mongoose.Types.ObjectId(),
      orderId: 'DSP-ORDER-1',
      sourceOrderId,
      sourceOrderType: 'Order',
      status: 'to-pack',
      statusVersion: 0,
      items: [{ sku: 'AC-SPLIT-12K', name: 'Split AC', qty: 2, confirmed: true }],
    };

    const stockCalls = [];
    const orderUpdates = [];
    Inventory.findOneAndUpdate = async (query, update) => {
      stockCalls.push({ query, update });
      return { sku: 'AC-SPLIT-12K', available: 8 };
    };
    Order.findByIdAndUpdate = async (id, update) => {
      orderUpdates.push({ id, update });
      return { _id: id };
    };
    DispatchOrder.findOne = () => ({ session: () => ({ lean: async () => order }) });
    DispatchOrder.findOneAndUpdate = async (_filter, update) => ({ ...order, ...update.$set, statusVersion: 1 });
    Activity.create = async (docs) => docs;

    await service.updateOrder(
      'DSP-ORDER-1',
      { status: 'ready', courier: 'FastEx', trackId: 'TRK-99', statusVersion: 0 },
      { role: 'INVENTORY', fullName: 'Ivy' },
    );

    assert.equal(stockCalls.length, 1);
    assert.deepEqual(stockCalls[0].query, { sku: 'AC-SPLIT-12K', available: { $gte: 2 } });
    assert.equal(orderUpdates[0].update.$set.orderStatus, 'Inventory Approved');
    assert.equal(orderUpdates[0].update.$set.deliveryTrackingId, 'TRK-99');

    // Undo back to to-pack restores stock and reverts orderStatus
    order.status = 'ready';
    order.lastMovedAt = new Date();
    await service.updateOrder(
      'DSP-ORDER-1',
      { status: 'to-pack', undo: true, statusVersion: 0 },
      { role: 'INVENTORY', fullName: 'Ivy' },
    );
    assert.equal(stockCalls.length, 2);
    assert.deepEqual(stockCalls[1].query, { sku: 'AC-SPLIT-12K' });
    assert.equal(orderUpdates[1].update.$set.orderStatus, 'Payment Confirmed');
  });

  it('createDispatchOrderFromOrder resolves canonical Inventory SKU from productId', async () => {
    const prodId = new mongoose.Types.ObjectId();
    Inventory.find = () => ({ lean: async () => [{ _id: prodId, sku: 'INV-AC-001' }] });
    DispatchOrder.exists = async () => false;
    let createdDoc = null;
    DispatchOrder.create = async (docs) => {
      createdDoc = docs[0];
      return docs;
    };
    Activity.create = async (docs) => docs;

    const order = {
      _id: new mongoose.Types.ObjectId(),
      orderReference: 'ALX-BO-0042',
      items: [{ productId: String(prodId), name: 'AirLux 12K', quantity: 1, purchaseType: 'buy_only' }],
      shippingDetails: { address: '123 Main', city: 'Colombo', phone: '0771234567' },
    };

    const result = await dispatchService.createDispatchOrderFromOrder(order, 'Jane Customer');
    assert.ok(result);
    assert.equal(createdDoc.items[0].sku, 'INV-AC-001');
  });
});
