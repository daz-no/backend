const assert = require('assert');
const mongoose = require('mongoose');
const serviceHistoryController = require('../../src/modules/shared/service-history/serviceHistory.controller');
const ServiceRequest = require('../../src/modules/shared/repair/repair.model');
const Installation = require('../../src/modules/shared/installation/installation.model');
const Inspection = require('../../src/modules/shared/inspection/inspectionTicket.model');
const Maintenance = require('../../src/modules/shared/maintenance/maintenance.model');

const makeChain = (Model, data) => {
  const populated = [];
  return {
    populate(path) {
      const key = typeof path === 'object' ? path.path : path;
      if (!Model.schema.path(key) && Model.schema.options.strictPopulate !== false) {
        throw new Error(`StrictPopulateError: Cannot populate path '${key}' on ${Model.modelName}`);
      }
      populated.push(key);
      return this;
    },
    async lean() {
      return data;
    },
    _populated: populated
  };
};

describe('Service History Controller', () => {
  let origFindOne = {};
  let origFind = {};

  beforeEach(() => {
    origFindOne = {
      ServiceRequest: ServiceRequest.findOne,
      Installation: Installation.findOne,
      Inspection: Inspection.findOne,
      Maintenance: Maintenance.findOne,
    };
    origFind = {
      ServiceRequest: ServiceRequest.find,
      Installation: Installation.find,
      Inspection: Inspection.find,
      Maintenance: Maintenance.find,
    };
  });

  afterEach(() => {
    ServiceRequest.findOne = origFindOne.ServiceRequest;
    Installation.findOne = origFindOne.Installation;
    Inspection.findOne = origFindOne.Inspection;
    Maintenance.findOne = origFindOne.Maintenance;
    ServiceRequest.find = origFind.ServiceRequest;
    Installation.find = origFind.Installation;
    Inspection.find = origFind.Inspection;
    Maintenance.find = origFind.Maintenance;
  });

  it('returns history for Main Technician without StrictPopulateError or Team B lock-in', async () => {
    const customerId = new mongoose.Types.ObjectId();
    const maintDoc = {
      _id: new mongoose.Types.ObjectId(),
      ticketId: 'MS-0009',
      customerId,
      fullName: 'Alice Fernando',
      productType: 'Split AC 18000 BTU',
      date: new Date('2026-04-10T00:00:00Z'),
      status: 'In Progress',
      assignedTeamId: { teamName: 'Team A' },
      isUnderWarranty: true
    };
    const repairDoc = {
      _id: new mongoose.Types.ObjectId(),
      serviceRequestRef: 'SRQ-0002',
      customerId,
      productType: 'Split AC 18000 BTU',
      date: new Date('2026-03-01T00:00:00Z'),
      status: 'Completed',
      assignedTeamName: 'Team B',
      isUnderWarranty: false
    };

    ServiceRequest.findOne = () => makeChain(ServiceRequest, null);
    Installation.findOne = () => makeChain(Installation, null);
    Inspection.findOne = () => makeChain(Inspection, null);
    Maintenance.findOne = () => makeChain(Maintenance, maintDoc);

    ServiceRequest.find = () => makeChain(ServiceRequest, [repairDoc]);
    Installation.find = () => makeChain(Installation, []);
    Inspection.find = () => makeChain(Inspection, []);
    Maintenance.find = () => makeChain(Maintenance, [maintDoc]);

    let statusCode = 200;
    let payload = null;
    const req = { params: { id: 'MS-0009' }, query: { source: 'maintenance' } };
    const res = {
      status(code) { statusCode = code; return this; },
      json(body) { payload = body; return this; }
    };

    await serviceHistoryController.getCustomerHistory(req, res);

    assert.strictEqual(statusCode, 200);
    assert.strictEqual(payload.success, true);
    assert.strictEqual(payload.data.history.length, 2);
    assert.strictEqual(payload.data.history[0].ticketId, 'MS-0009');
    assert.strictEqual(payload.data.history[0].assignedTeam, 'Team A');
    assert.strictEqual(payload.data.history[1].ticketId, 'SRQ-0002');
  });

  it('filters customer history by requested teamName when provided by a service team portal', async () => {
    const customerId = new mongoose.Types.ObjectId();
    const maintDoc = {
      _id: new mongoose.Types.ObjectId(),
      ticketId: 'MS-0010',
      customerId,
      productType: 'Cassette AC',
      date: new Date('2026-04-10T00:00:00Z'),
      status: 'In Progress',
      assignedTeamId: { teamName: 'Team A' },
      isUnderWarranty: true
    };
    const repairDoc = {
      _id: new mongoose.Types.ObjectId(),
      serviceRequestRef: 'SRQ-0010',
      customerId,
      productType: 'Cassette AC',
      date: new Date('2026-03-01T00:00:00Z'),
      status: 'Completed',
      assignedTeamName: 'Team B',
      isUnderWarranty: false
    };

    ServiceRequest.findOne = () => makeChain(ServiceRequest, repairDoc);
    Installation.findOne = () => makeChain(Installation, null);
    Inspection.findOne = () => makeChain(Inspection, null);
    Maintenance.findOne = () => makeChain(Maintenance, null);

    ServiceRequest.find = () => makeChain(ServiceRequest, [repairDoc]);
    Installation.find = () => makeChain(Installation, []);
    Inspection.find = () => makeChain(Inspection, []);
    Maintenance.find = () => makeChain(Maintenance, [maintDoc]);

    let statusCode = 200;
    let payload = null;
    const req = { params: { id: 'SRQ-0010' }, query: { source: 'service', teamName: 'Service Team B' } };
    const res = {
      status(code) { statusCode = code; return this; },
      json(body) { payload = body; return this; }
    };

    await serviceHistoryController.getCustomerHistory(req, res);

    assert.strictEqual(statusCode, 200);
    assert.strictEqual(payload.success, true);
    assert.strictEqual(payload.data.history.length, 1);
    assert.strictEqual(payload.data.history[0].ticketId, 'SRQ-0010');
  });
});
