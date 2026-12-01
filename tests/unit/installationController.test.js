const assert = require('assert');
const mongoose = require('mongoose');
const installationController = require('../../src/modules/shared/installation/installation.controller');
const Installation = require('../../src/modules/shared/installation/installation.model');
const Customer = require('../../src/modules/user/user.model');
const TechTeam = require('../../src/modules/shared/tech-teams/techTeam.model');

describe('Installation Controller', () => {
  let origInstFind;
  let origInstFindOne;
  let origInstFindById;
  let origCustFind;
  let origTeamCollFind;

  beforeEach(() => {
    origInstFind = Installation.find;
    origInstFindOne = Installation.findOne;
    origInstFindById = Installation.findById;
    origCustFind = Customer.find;
    origTeamCollFind = TechTeam.collection.find;
  });

  afterEach(() => {
    Installation.find = origInstFind;
    Installation.findOne = origInstFindOne;
    Installation.findById = origInstFindById;
    Customer.find = origCustFind;
    TechTeam.collection.find = origTeamCollFind;
  });

  it('resolves TechTeam ObjectIds when fetching all installations', async () => {
    const teamObjectId = new mongoose.Types.ObjectId();
    const customerId = new mongoose.Types.ObjectId();
    let capturedTeamIds = [];

    Installation.find = () => ({
      populate() { return this; },
      async lean() {
        return [{
          _id: new mongoose.Types.ObjectId(),
          ticketId: 'INST-1001',
          customerId,
          assignedTeamId: teamObjectId,
          status: 'Assigned'
        }];
      }
    });

    Customer.find = () => ({
      async lean() {
        return [{ _id: customerId, fullName: 'Nimal Perera', address: 'Colombo' }];
      }
    });

    TechTeam.collection.find = (query) => {
      capturedTeamIds = query._id.$in;
      return {
        async toArray() {
          return [{ _id: teamObjectId, teamName: 'Service Team A' }];
        }
      };
    };

    let payload = null;
    await installationController.getAllInstallations(
      { query: {} },
      { status() { return this; }, json(body) { payload = body; return this; } }
    );

    assert.strictEqual(payload.success, true);
    assert.strictEqual(payload.data[0].assignedTeamName, 'Service Team A');
    assert.ok(capturedTeamIds.some((id) => id instanceof mongoose.Types.ObjectId && id.equals(teamObjectId)));
  });

  it('reloads finalized installation by installation._id after completing by ticketId', async () => {
    const instId = new mongoose.Types.ObjectId();
    let reloadedWith = null;

    Installation.findOne = async () => ({
      _id: instId,
      ticketId: 'INST-2002',
      status: 'In Progress',
      async save() { return this; }
    });

    Installation.findById = (id) => {
      reloadedWith = id;
      return {
        async populate() {
          return {
            _id: instId,
            ticketId: 'INST-2002',
            status: 'Completed',
            maintenanceScheduleId: { _id: new mongoose.Types.ObjectId(), status: 'New' }
          };
        }
      };
    };

    let statusCode = 200;
    let payload = null;
    await installationController.completeInstallation(
      { params: { id: 'INST-2002' } },
      { status(code) { statusCode = code; return this; }, json(body) { payload = body; return this; } }
    );

    assert.strictEqual(statusCode, 200);
    assert.strictEqual(payload.success, true);
    assert.strictEqual(payload.scheduleCreated, true);
    assert.strictEqual(String(reloadedWith), String(instId));
  });
});
