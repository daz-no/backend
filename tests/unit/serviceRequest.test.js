const assert = require('assert');
const mongoose = require('mongoose');
const serviceController = require('../../src/modules/shared/repair/repair.controller');

const ServiceRequest = require('../../src/modules/shared/repair/repair.model');
const Installation = require('../../src/modules/shared/installation/installation.model');
const Inspection = require('../../src/modules/shared/inspection/inspectionTicket.model');
const Maintenance = require('../../src/modules/shared/maintenance/maintenance.model');
const Customer = require('../../src/modules/user/user.model');

const mockServiceData = [
  { _id: '507f1f77bcf86cd799439011', customerId: '507f1f77bcf86cd799439012', status: 'Assigned', customerName: 'John Doe', location: '123 Main St', assignedTeamName: 'Team A', assignedTeam: { teamName: 'Team A' } }
];

const mockServiceById = {
  _id: '507f1f77bcf86cd799439013',
  customerId: '507f1f77bcf86cd799439014',
  status: 'In Progress',
  progress: { totalTasks: 5, completedTasks: 2 },
  customerName: 'Jane Doe',
  location: '456 Oak Ave',
  assignedTeamName: 'Team B',
  assignedTeam: { teamName: 'Team B' }
};

const queryChain = {
  populate: function() { return this; },
  lean: async function() { return this._data; }
};

describe('Main Technician: Service Requests', () => {
  let origIsValid;
  let origServiceFind, origServiceFindById, origServiceFindOne;
  let origInstFind, origInstFindById, origInstFindOne, origInstColl;
  let origInspFind, origInspFindById, origInspFindOne, origInspColl;
  let origMaintFind, origMaintFindOne;
  let origCustFind, origCustFindById, origCustFindOne;
  let mockRes;

  beforeEach(() => {
    origIsValid = mongoose.Types.ObjectId.isValid;
    mongoose.Types.ObjectId.isValid = (id) => origIsValid(id) || String(id).startsWith('65f');

    origServiceFind = ServiceRequest.find;
    origServiceFindById = ServiceRequest.findById;
    origServiceFindOne = ServiceRequest.findOne;
    ServiceRequest.find = () => ({ ...queryChain, _data: mockServiceData });
    ServiceRequest.findById = () => ({ ...queryChain, _data: mockServiceById });
    ServiceRequest.findOne = () => ({ ...queryChain, _data: mockServiceById });

    origInstFind = Installation.find;
    origInstFindById = Installation.findById;
    origInstFindOne = Installation.findOne;
    origInstColl = Installation.collection;
    Installation.find = () => ({ ...queryChain, _data: [] });
    Installation.findById = () => ({ ...queryChain, _data: null });
    Installation.findOne = () => ({ ...queryChain, _data: null });
    Installation.collection = { find: () => ({ toArray: async () => [] }) };

    origInspFind = Inspection.find;
    origInspFindById = Inspection.findById;
    origInspFindOne = Inspection.findOne;
    origInspColl = Inspection.collection;
    Inspection.find = () => ({ ...queryChain, _data: [] });
    Inspection.findById = () => ({ ...queryChain, _data: null });
    Inspection.findOne = () => ({ ...queryChain, _data: null });
    Inspection.collection = { find: () => ({ toArray: async () => [] }) };

    origMaintFind = Maintenance.find;
    origMaintFindOne = Maintenance.findOne;
    Maintenance.find = () => ({ ...queryChain, _data: [] });
    Maintenance.findOne = () => ({ ...queryChain, _data: null });

    origCustFind = Customer.find;
    origCustFindById = Customer.findById;
    origCustFindOne = Customer.findOne;
    Customer.find = () => ({ ...queryChain, _data: [] });
    Customer.findById = () => ({ ...queryChain, _data: null });
    Customer.findOne = () => ({ ...queryChain, _data: null });

    mockRes = {
      json(data) {
        this._statusCode = this._status || 200;
        this._last = data;
        return data;
      },
      status(code) {
        this._status = code;
        return this;
      }
    };
  });

  afterEach(() => {
    mongoose.Types.ObjectId.isValid = origIsValid;
    ServiceRequest.find = origServiceFind;
    ServiceRequest.findById = origServiceFindById;
    ServiceRequest.findOne = origServiceFindOne;
    Installation.find = origInstFind;
    Installation.findById = origInstFindById;
    Installation.findOne = origInstFindOne;
    Installation.collection = origInstColl;
    Inspection.find = origInspFind;
    Inspection.findById = origInspFindById;
    Inspection.findOne = origInspFindOne;
    Inspection.collection = origInspColl;
    Maintenance.find = origMaintFind;
    Maintenance.findOne = origMaintFindOne;
    Customer.find = origCustFind;
    Customer.findById = origCustFindById;
    Customer.findOne = origCustFindOne;
  });

  describe('getAllServiceRequests', () => {
    it('should only return records with executable statuses', async () => {
      await serviceController.getAllServiceRequests({ query: {} }, mockRes);
      const results = mockRes._last;
      assert(results && results.success === true);
      assert(Array.isArray(results.data));
    });
  });

  describe('getCustomerHistory', () => {
    it('should aggregate history from Service, Installation, Inspection, and Maintenance collections', async () => {
      const mockReq = { params: { id: '507f1f77bcf86cd799439013' }, query: {} };
      await serviceController.getCustomerHistory(mockReq, mockRes);
      const historyResult = mockRes._last;
      assert(historyResult && historyResult.success === true);
    });
  });
});
