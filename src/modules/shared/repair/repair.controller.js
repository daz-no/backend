const ServiceRequest = require('./repair.model');
const Installation = require('../installation/installation.model');
const Inspection = require('../inspection/inspectionTicket.model');
const Maintenance = require('../maintenance/maintenance.model');
const Customer = require('../../user/user.model');
const mongoose = require('mongoose');
const {
  EXECUTION_STATUS,
  REQUEST_TYPES,
  STATUS_GROUPS,
  DEFAULTS,
} = require('../../../constants/enums');

const VISIBLE_STATUSES = STATUS_GROUPS.SERVICE_REQUEST_VISIBLE;

const resolveProductType = (record) => {
  const productDetails = record?.productDetails || {};
  const serviceTicket = record?.serviceTicketId || {};
  const order = record?.orderId || {};
  return record?.productType
    || record?.detailedProductType
    || productDetails.detailedType
    || productDetails.generalType
    || record?.acUnitModel
    || serviceTicket.acUnitModel
    || order.itemName
    || order.productType
    || record?.repairType
    || 'N/A';
};

exports.getAllServiceRequests = async (req, res) => {
  try {
    const { status } = req.query;
    const query = {};

    if (status && status !== 'All') {
      query.status = status;
    }

    const serviceRequests = await ServiceRequest.find(query)
      .populate('customerId', 'fullName name address')
      .populate('serviceTicketId', 'acUnitModel')
      .populate('orderId', 'itemName productType')
      .lean();

    const data = serviceRequests.map((item) => ({
      ...item,
      fullName: item.customerId?.fullName || item.fullName || DEFAULTS.UNKNOWN_CUSTOMER,
      customerName: item.customerId?.fullName || item.fullName || DEFAULTS.UNKNOWN_CUSTOMER,
      location: item.customerId?.address || item.location || '-',
      productType: resolveProductType(item),
      assignedTeam: item.assignedTeamName || DEFAULTS.UNASSIGNED
    }));

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.getServiceRequestById = async (req, res) => {
  try {
    const id = req.params.id;
    const query = mongoose.Types.ObjectId.isValid(id)
      ? { $or: [{ _id: id }, { serviceRequestRef: id }, { serviceRequestId: id }] }
      : { $or: [{ serviceRequestRef: id }, { serviceRequestId: id }] };

    const service = await ServiceRequest.findOne(query)
      .populate('customerId', 'fullName name email phoneNumber contactNo address')
      .populate('serviceTicketId', 'acUnitModel')
      .populate('orderId', 'itemName productType')
      .lean();

    if (!service) return res.status(404).json({ success: false, message: 'Not found' });

    const overallProgress = service.progress?.totalTasks > 0
      ? Math.round((service.progress.completedTasks / service.progress.totalTasks) * 100)
      : 0;
      
    const mappedService = {
      ...service,
      customerName: service.customerId?.fullName || service.fullName || DEFAULTS.UNKNOWN_CUSTOMER,
      productType: resolveProductType(service),
      serviceDescription: service.description || service.serviceDescription || service.notes || service.subject || '-',
    };
    if (mappedService.customerId) {
        mappedService.customerId.name = mappedService.customerId.fullName || mappedService.customerId.name;
        mappedService.customerId.contactNo = mappedService.customerId.phoneNumber || mappedService.customerId.contactNo;
    }

    res.json({ success: true, data: { ...mappedService, overallProgress } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.getCustomerHistory = async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!id) {
      return res.status(400).json({ success: false, message: 'Invalid ID' });
    }

    const source = String(req.query.source || REQUEST_TYPES.SERVICE).toLowerCase();
    const sourceModel = source === REQUEST_TYPES.INSTALLATION.toLowerCase()
      ? Installation
      : source === REQUEST_TYPES.INSPECTION.toLowerCase()
        ? Inspection
        : source === REQUEST_TYPES.MAINTENANCE.toLowerCase()
          ? Maintenance
          : ServiceRequest;

    const buildFilters = () => {
      const orFilters = [];
      if (mongoose.Types.ObjectId.isValid(id)) {
        orFilters.push({ _id: new mongoose.Types.ObjectId(id) });
      }
      const numId = Number(id);
      if (!Number.isNaN(numId)) {
        orFilters.push({ ticketId: numId });
      }
      orFilters.push({ ticketId: id });
      orFilters.push({ ticketRef: id });
      orFilters.push({ serviceRequestRef: id });
      orFilters.push({ serviceRequestId: id });
      return orFilters;
    };

    const loadBySource = async () => {
      const filters = buildFilters();
      return sourceModel.findOne({ $or: filters }).lean();
    };

    const loadFromAnyCollection = async () => {
      const filters = buildFilters();
      const [serviceAnchor, installationAnchor, inspectionAnchor, maintenanceAnchor] = await Promise.all([
        ServiceRequest.findOne({ $or: filters }).lean(),
        Installation.findOne({ $or: filters }).lean(),
        Inspection.findOne({ $or: filters }).lean(),
        Maintenance.findOne({ $or: filters }).lean()
      ]);

      return serviceAnchor || installationAnchor || inspectionAnchor || maintenanceAnchor || null;
    };

    const anchor = (await loadBySource()) || (await loadFromAnyCollection());
    if (!anchor) {
      return res.status(404).json({ success: false, message: 'Record not found' });
    }

    const rawAnchorCustomer = anchor.customerId || anchor.customer || anchor.userId;
    
    const anchorCustomerId = typeof rawAnchorCustomer === 'object' && rawAnchorCustomer?._id
      ? rawAnchorCustomer._id
      : rawAnchorCustomer;
    const anchorCustomerIdStr = anchorCustomerId ? String(anchorCustomerId) : null;
    
    if (!anchorCustomerIdStr) {
      return res.json({
        success: true,
        data: {
          customerId: null,
          summary: {
            customerName: 'Unknown Customer',
            location: anchor.location || '-',
            productType: anchor.productType || 'N/A',
            installationDate: anchor.serviceDate || anchor.date || null
          },
          history: []
        }
      });
    }

    const customerIdCandidates = [anchorCustomerId, anchorCustomerIdStr].filter((value) => value !== null && value !== undefined);
    if (mongoose.Types.ObjectId.isValid(anchorCustomerIdStr)) {
      customerIdCandidates.push(new mongoose.Types.ObjectId(anchorCustomerIdStr));
    }



    const toCustomerIdString = (value) => {
      if (!value) return '';
      if (typeof value === 'string') return value;
      if (typeof value === 'object') {
        if (value._id) return String(value._id);
        if (value.id) return String(value.id);
      }
      return String(value);
    };

    const isSameCustomer = (item) => {
      const itemCustomer = item?.customerId || item?.customer || item?.userId;
      return toCustomerIdString(itemCustomer) === anchorCustomerIdStr;
    };

    const customerQuery = {
      $or: [
        { customerId: { $in: customerIdCandidates } },
        { customer: { $in: customerIdCandidates } },
        { userId: { $in: customerIdCandidates } }
      ]
    };

    const [services, installations, inspections, maintenances, customer] = await Promise.all([
      ServiceRequest.find(customerQuery).lean(),
      Installation.find(customerQuery).lean(),
      Inspection.find(customerQuery).lean(),
      Maintenance.find(customerQuery).lean(),
      Customer.findById(mongoose.Types.ObjectId.isValid(anchorCustomerIdStr) ? anchorCustomerIdStr : null).lean()
    ]);

    const filteredServices = services.filter(isSameCustomer);
    const filteredInstallations = installations.filter(isSameCustomer);
    const filteredInspections = inspections.filter(isSameCustomer);
    const filteredMaintenances = maintenances.filter(isSameCustomer);

    const latestInstallation = filteredInstallations
      .slice()
      .sort((a, b) => new Date(b.date || b.serviceDate || b.createdAt || 0).getTime() - new Date(a.date || a.serviceDate || a.createdAt || 0).getTime())[0];

    const toHistoryItem = (item, type) => {
      const rawStatus = String(item.status || EXECUTION_STATUS.ASSIGNED);
      let normalizedStatus = STATUS_GROUPS.HISTORY_NORMALIZED.includes(rawStatus)
        ? rawStatus
        : EXECUTION_STATUS.ASSIGNED;
      
      if (rawStatus.toUpperCase() === 'INSPECTED') {
        normalizedStatus = EXECUTION_STATUS.COMPLETED;
      }

      return {
        ticketId: item.serviceRequestId || item.serviceRequestRef || item.ticketId || item.ticketRef || `#${String(item._id)}`,
        serviceType: type,
        productType: item.productType || item.acUnitModel || item.category || item.repairType || (latestInstallation?.productType) || 'N/A',
        date: item.serviceDate || item.date || item.createdAt || null,
        status: normalizedStatus,
        assignedTeam: type === REQUEST_TYPES.INSPECTION
          ? DEFAULTS.INSPECTION_TEAM_NAME
          : (item.assignedTeamName || DEFAULTS.UNASSIGNED),
        warrantyStatus: type === REQUEST_TYPES.INSPECTION
          ? 'Warranty Period not started yet'
          : type === REQUEST_TYPES.INSTALLATION
            ? (normalizedStatus === EXECUTION_STATUS.COMPLETED ? 'Warranty Activated' : 'Warranty Period not started yet')
            : (item.isUnderWarranty ? 'Warranty Claimed' : 'Warranty Not Claimed')
      };
    };

    const history = [
      ...filteredServices.map((item) => toHistoryItem(item, REQUEST_TYPES.SERVICE)),
      ...filteredInstallations.map((item) => toHistoryItem(item, REQUEST_TYPES.INSTALLATION)),
      ...filteredInspections.map((item) => toHistoryItem(item, REQUEST_TYPES.INSPECTION)),
      ...filteredMaintenances.map((item) => toHistoryItem(item, REQUEST_TYPES.MAINTENANCE)),
    ].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

    res.json({
      success: true,
      data: {
        customerId: anchorCustomerIdStr,
        summary: {
          customerName: customer?.fullName || 'Unknown Customer',
          location: customer?.address || anchor.location || '-',
          productType: anchor.productType || latestInstallation?.productType || 'N/A',
          installationDate: anchor.serviceDate || anchor.date || latestInstallation?.serviceDate || latestInstallation?.date || null
        },
        history
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};


