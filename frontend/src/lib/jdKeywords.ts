// Keywords from each post's job description, for the Keywords button on the Candidates page. They help HR find the
// candidates whose CV mentions a term; they are not part of the screening score and never change it.
import { candidateIndex } from './candidateFilter';
import { autoKeywords } from './scorer';
import { displayName, extractSkills, matchSkill, TAXONOMY } from './skills';
import type { Candidate, EduReq, Job } from './types';

/** The rows of the Keywords panel: the six criteria of the post's scoring (Candidates page → Criteria). */
export type RowKey = 'required' | 'experience' | 'nice' | 'education' | 'credentials' | 'keywords';
export const ROWS: { key: RowKey; label: string; hint: string }[] = [
  { key: 'required', label: 'Required skills', hint: 'e.g. Python' },
  { key: 'experience', label: 'Experience', hint: 'e.g. 20 years' },
  { key: 'nice', label: 'Nice-to-have skills', hint: 'e.g. Power BI' },
  { key: 'education', label: 'Education', hint: "e.g. Master's" },
  { key: 'credentials', label: 'Certifications & projects', hint: 'e.g. PMP' },
  { key: 'keywords', label: 'Keywords', hint: 'e.g. GeoAI' },
];

type Level = 'none' | 'bachelor' | 'master' | 'phd';
type AdPost = { title: string; minExperience: number; level: Level } & Record<RowKey, string[]>;

/**
 * The 33 posts of the vacancy announcement of 3 Oct 2026, by post id: for each scoring criterion, entries taken from
 * the post's job description in the announcement (those descriptions are not stored with the posts). The title guards
 * against another database reusing the same ids.
 */
const ANNOUNCEMENT_2026_10: Record<number, AdPost> = {
  38: { title: "Manager Construction Engineers Management", minExperience: 10, level: 'master',
    required: ["Civil Engineering", "Construction Management", "Project Management", "Contract Management", "Infrastructure", "Scheduling"], experience: ["10+ years", "12+ years", "15+ years", "Construction Manager", "Project Manager", "Resident Engineer"], nice: ["Disaster Management", "Primavera", "AutoCAD", "FIDIC", "PEC"], education: ["Master's degree", "Construction Engineering Management", "Construction Management", "Construction Engineering", "Contract Management", "Project Management"], credentials: ["PMP", "PEC", "FIDIC", "PRINCE2", "Infrastructure project"], keywords: ["Reconstruction", "Rehabilitation", "Damage assessment", "Cost estimation", "Quality control"] },
  39: { title: "Manager Construction Engineering & Resilience Management", minExperience: 10, level: 'master',
    required: ["Construction Management", "Project Management", "Contract Management", "Disaster Management", "Structural", "Infrastructure", "Leadership"], experience: ["10+ years", "12+ years", "15+ years", "Construction Manager", "Project Manager", "Structural Engineer"], nice: ["BIM", "Revit", "Navisworks", "AutoCAD", "Primavera", "Civil 3D", "Power BI", "Technical Writing"], education: ["Master's degree", "Construction Engineering Management", "Contract Management", "Construction Management", "Construction Engineering", "Project Management"], credentials: ["PMP", "PEC", "Autodesk Certified", "PRINCE2", "Retrofitting project"], keywords: ["Resilience", "Simulation", "Seismic", "Retrofitting", "Risk assessment"] },
  40: { title: "Deputy Manager - Water Resources & Flood Resilience", minExperience: 4, level: 'master',
    required: ["Hydrology", "Hydraulics", "HEC-RAS", "HEC-HMS", "GIS", "Drainage", "Watershed"], experience: ["4+ years", "6+ years", "9+ years", "Hydrologist", "Water Resources Engineer", "Hydraulic Engineer"], nice: ["SWMM", "ArcGIS", "QGIS", "AutoCAD", "Civil 3D", "MIKE FLOOD", "Earth Engine", "Remote Sensing"], education: ["Master's degree", "Water Resources", "Water Resource", "Hydrology", "Hydraulics", "Hydraulic Engineering", "Irrigation"], credentials: ["PEC", "Flood study", "Drainage design", "Dam project", "Hydrological modelling"], keywords: ["Flood risk", "Groundwater", "Dam", "Culverts", "Irrigation"] },
  41: { title: "Deputy Manager - AI & Computer Vision", minExperience: 4, level: 'master',
    required: ["Deep Learning", "Computer Vision", "Object Detection", "Segmentation", "NLP", "Python", "PyTorch"], experience: ["4+ years", "6+ years", "9+ years", "Machine Learning Engineer", "Computer Vision Engineer", "AI Engineer"], nice: ["TensorFlow", "YOLO", "Hugging Face", "FastAPI", "Docker", "Git", "CUDA"], education: ["Master's degree", "Artificial Intelligence", "Machine Learning", "Computer Vision", "Data Science", "Computer Science"], credentials: ["TensorFlow Developer", "AWS Certified", "Deep Learning Specialization", "Kaggle", "Object detection project"], keywords: ["GeoAI", "Image classification", "OpenCV", "Imagery", "Drones"] },
  42: { title: "Assistant Manager - BIM & Digital Infrastructure", minExperience: 0, level: 'bachelor',
    required: ["BIM", "Revit", "Navisworks", "Clash Detection", "AutoCAD", "Digital Twin"], experience: ["1+ years", "2+ years", "3+ years", "BIM Modeler", "BIM Coordinator", "Architect"], nice: ["Civil 3D", "BIM 360", "InfraWorks", "Dynamo", "Synchro", "Autodesk Certified", "ISO 19650"], education: ["Bachelor's degree", "Architecture", "Architectural", "B.Arch", "Civil Engineering", "Construction"], credentials: ["Autodesk Certified", "Revit Certified", "ISO 19650", "BIM project", "Digital twin project"], keywords: ["Take-off", "Design coordination", "MEP", "3D modeling", "As-built"] },
  43: { title: "General Manager (IT)", minExperience: 16, level: 'master',
    required: ["IT Infrastructure", "Networking", "Network Security", "Disaster Recovery", "IT Strategy", "Project Management", "Leadership"], experience: ["16+ years", "18+ years", "21+ years", "IT Manager", "Head of IT", "IT Director"], nice: ["Helpdesk", "Data Center", "Virtualization", "ITIL", "ISO 27001", "Information Security", "Cloud"], education: ["Master's degree", "Computer Science", "Software Engineering", "Information Technology", "Computer Engineering", "Computer Networking"], credentials: ["ITIL", "PMP", "CISSP", "CCNP", "ISO 27001"], keywords: ["Governance", "Digital transformation", "Security policy", "IT operations", "Servers"] },
  44: { title: "Assistant Manager (System Admin)", minExperience: 0, level: 'bachelor',
    required: ["Windows Server", "Active Directory", "DNS", "Virtualization", "Networking", "Troubleshooting", "Backup"], experience: ["1+ years", "2+ years", "3+ years", "System Administrator", "Network Administrator", "IT Officer"], nice: ["VMware", "Hyper-V", "Linux", "Hardware", "CCNA", "Video Wall", "Zoom"], education: ["Bachelor's degree", "Computer Science", "Information Technology", "Software Engineering", "Computer Engineering", "Computer Networking"], credentials: ["MCSA", "MCSE", "CCNA", "VMware Certified", "CompTIA"], keywords: ["System administration", "Servers", "Group policy", "DHCP", "Domain"] },
  45: { title: "Assistant Manager (IT Ops)", minExperience: 0, level: 'bachelor',
    required: ["Technical Support", "Troubleshooting", "Hardware", "Networking", "Windows", "Maintenance"], experience: ["1+ years", "2+ years", "3+ years", "IT Support Engineer", "IT Officer", "Help Desk"], nice: ["Video Conferencing", "Video Wall", "SMD", "Zoom", "Audio", "CCNA", "Mobile App"], education: ["Bachelor's degree", "Computer Science", "Artificial Intelligence", "Information Technology", "Software Engineering", "Computer Engineering", "Computer Networking"], credentials: ["CompTIA", "CCNA", "MCSA", "Microsoft Certified", "ITIL"], keywords: ["IT operations", "Help desk", "IT support", "Desktop", "Installation"] },
  46: { title: "Assistant Manager (NWs & Comm)", minExperience: 0, level: 'bachelor',
    required: ["Networking", "Routers", "Switching", "Firewall", "VPN", "Network Security", "VoIP"], experience: ["1+ years", "2+ years", "3+ years", "Network Engineer", "Network Administrator", "NOC Engineer"], nice: ["CCNA", "CCNP", "Cisco", "Cybersecurity", "Video Conferencing", "Patch Management", "NMS"], education: ["Bachelor's degree", "Computer Science", "Computer Networks", "Information Technology", "Computer Networking", "Telecommunication", "Computer Engineering", "Software Engineering"], credentials: ["CCNA", "CCNP", "Fortinet", "JNCIA", "Network+"], keywords: ["OSPF", "BGP", "VLAN", "WAN", "QoS"] },
  47: { title: "Assistant Manager AI Dev Ops", minExperience: 0, level: 'bachelor',
    required: ["Python", "Machine Learning", "MLOps", "DevOps", "Docker", "CI/CD", "SQL", "REST API", "LLM"], experience: ["1+ years", "2+ years", "3+ years", "ML Engineer", "MLOps Engineer", "DevOps Engineer"], nice: ["Kubernetes", "Git", "Linux", "MLflow", "RAG", "AWS", "Azure", "PyTorch"], education: ["Bachelor's degree", "Artificial Intelligence", "Computer Science", "Software Engineering", "Data Science", "Information Technology"], credentials: ["AWS Certified", "Microsoft Certified", "CKA", "TensorFlow Developer", "Google Cloud Certified"], keywords: ["Pipelines", "Deployment", "Generative AI", "Real-time", "LangChain"] },
  48: { title: "Deputy Manager (Broadcast Operations & Playout)", minExperience: 4, level: 'bachelor',
    required: ["Broadcast", "MCR", "Playout", "Transmission", "Live Streaming", "Production", "Television"], experience: ["4+ years", "6+ years", "9+ years", "Broadcast Engineer", "Producer", "MCR Operator"], nice: ["OTT", "PCR", "Control Room", "Outside Broadcast", "Encoding", "Ingest", "vMix", "Video Editing"], education: ["Bachelor's degree", "Mass Communication", "Information Technology", "Computer Science", "Social Sciences", "Social Science", "Communication", "Communications"], credentials: ["PTV", "Live event", "Outside broadcast", "Documentary", "Live coverage"], keywords: ["Broadcasting", "TV", "On-air", "Newsroom", "Live"] },
  49: { title: "Assistant Manager (Graphic, Animation and Visualization)", minExperience: 0, level: 'bachelor',
    required: ["Motion Graphics", "Animation", "Graphic Design", "Infographics", "VFX", "Compositing", "Video Editing"], experience: ["1+ years", "2+ years", "3+ years", "Motion Graphics Designer", "Animator", "Graphic Designer"], nice: ["After Effects", "Premiere", "Photoshop", "Illustrator", "Blender", "Cinema 4D", "Maya", "Storyboarding"], education: ["Bachelor's degree", "Mass Communication", "Information Technology", "Computer Science", "Social Sciences", "Social Science", "Communication", "Media"], credentials: ["Adobe Certified", "Portfolio", "Behance", "Animated explainer", "Showreel"], keywords: ["Keyframe", "Lower thirds", "Branding", "Typography", "Rendering"] },
  50: { title: "Deputy Manager (Emerging Technologies & Innovation)", minExperience: 4, level: 'bachelor',
    required: ["Artificial Intelligence", "Machine Learning", "IoT", "Digital Twin", "Robotics", "Research", "Digital Transformation"], experience: ["4+ years", "6+ years", "9+ years", "Research Engineer", "Innovation Lead", "Technology Consultant"], nice: ["Disaster Management", "UAV", "Cloud", "Data Science", "Automation", "GIS", "Climate Change"], education: ["Bachelor's degree", "Computer Science", "Artificial Intelligence", "Data Science", "Software Engineering", "Computer Engineering", "Information Technology", "Robotics"], credentials: ["AWS Certified", "PMP", "Prototype project", "IoT project", "Drone project"], keywords: ["Innovation", "Prototype", "Pilot", "Startups", "Emerging technologies"] },
  51: { title: "Assistant Manager (Artificial Intelligence & Data Science)", minExperience: 0, level: 'bachelor',
    required: ["Python", "Machine Learning", "Artificial Intelligence", "Data Science", "Data Analysis", "LLM", "NLP", "SQL", "Statistics"], experience: ["1+ years", "2+ years", "3+ years", "Data Scientist", "Machine Learning Engineer", "AI Engineer"], nice: ["RAG", "Deep Learning", "Computer Vision", "Power BI", "Pandas", "GIS", "Time Series", "REST API"], education: ["Bachelor's degree", "Artificial Intelligence", "Data Science", "Computer Science", "Software Engineering", "Statistics", "Computational Science", "Computational Sciences"], credentials: ["TensorFlow Developer", "AWS Certified", "Kaggle", "Coursera", "Final year project"], keywords: ["GeoAI", "Predictive", "Dashboards", "Chatbot", "Geospatial"] },
  52: { title: "Assistant Manager (Humanitarian Coordination & Partnerships)", minExperience: 0, level: 'bachelor',
    required: ["Humanitarian", "Coordination", "Stakeholder Engagement", "Disaster Management", "Emergency Response", "Partnerships", "Report Writing"], experience: ["1+ years", "2+ years", "3+ years", "Coordination Officer", "Program Officer", "Liaison Officer"], nice: ["United Nations", "NGOs", "Donor", "Development Cooperation", "Workshops", "Relief"], education: ["Bachelor's degree", "Disaster Management", "International Relations", "IR", "Humanitarian", "Development Studies", "Public Administration", "MPA"], credentials: ["Sphere", "PHAP", "CHS", "Humanitarian Leadership", "Disaster response"], keywords: ["Development partners", "Situation reports", "Delegations", "MoU", "Liaison"] },
  53: { title: "Manager - (NGT)", minExperience: 10, level: 'bachelor',
    required: ["Python", "R", "SQL", "Data Analysis", "Statistics", "GIS", "Research", "Climate Change"], experience: ["10+ years", "12+ years", "15+ years", "Research Fellow", "Data Scientist", "Team Lead"], nice: ["Artificial Intelligence", "Disaster Management", "Data Visualization", "Remote Sensing", "Leadership", "Technical Writing", "Power BI"], education: ["Bachelor's degree", "Data Science", "Climate Change", "Environmental Sciences", "Environmental Science", "Computer Science", "Earth Sciences", "Earth Science"], credentials: ["Research grant", "Peer-reviewed", "Journal article", "PMP", "Google Earth Engine"], keywords: ["Policy briefs", "Publications", "Climate science", "Knowledge products", "Geospatial"] },
  54: { title: "Deputy Manager (NGT)", minExperience: 4, level: 'bachelor',
    required: ["Artificial Intelligence", "Data Analysis", "GIS", "Remote Sensing", "Disaster Management", "Research", "Coordination"], experience: ["4+ years", "6+ years", "9+ years", "Research Associate", "Project Coordinator", "GIS Analyst"], nice: ["Machine Learning", "Python", "Technical Writing", "Digital Transformation", "Dashboard", "Early Warning", "Power BI"], education: ["Bachelor's degree", "GIS", "Remote Sensing", "Space Science", "Computer Science", "Artificial Intelligence", "Data Science", "Information Technology"], credentials: ["Esri", "PMP", "Research project", "Google Earth Engine", "Coursera"], keywords: ["GeoAI", "Concept notes", "Proposals", "Capacity building", "DRR"] },
  55: { title: "Assistant Manager - (NGT)", minExperience: 0, level: 'bachelor',
    required: ["Data Analysis", "GIS", "Machine Learning", "Database", "Data Visualization", "Disaster Management", "Research"], experience: ["1+ years", "2+ years", "3+ years", "GIS Analyst", "Data Analyst", "Research Assistant"], nice: ["Python", "Remote Sensing", "Power BI", "Excel", "SQL", "Climate Change", "Communication"], education: ["Bachelor's degree", "Computer Science", "Artificial Intelligence", "Data Science", "Information Technology", "GIS", "Remote Sensing", "Engineering"], credentials: ["Esri", "Google Data Analytics", "Coursera", "GIS project", "Data analysis project"], keywords: ["GeoAI", "Geospatial", "Meteorological", "Datasets", "DRR"] },
  56: { title: "Assistant Manager (Procurement)", minExperience: 0, level: 'bachelor',
    required: ["Procurement", "PPRA", "Bidding", "Tenders", "Purchase", "Supply Chain", "Vendors"], experience: ["1+ years", "2+ years", "3+ years", "Procurement Officer", "Purchase Officer", "Supply Chain Officer"], nice: ["e-PADS", "ERP", "Excel", "Inventory", "Auditing", "Budget", "Contracts"], education: ["Bachelor's degree", "Supply Chain Management", "Supply Chain", "Business Administration", "Public Administration", "Management Sciences", "Management Science", "BBA"], credentials: ["CIPS", "CPSM", "PPRA training", "Certified Supply Chain", "Procurement certificate"], keywords: ["RFQs", "Purchase orders", "Quotations", "Comparative statement", "Tendering"] },
  57: { title: "Assistant Manager (Finance/ PPS - 7)", minExperience: 0, level: 'bachelor',
    required: ["Accounting", "Budget", "Reconciliation", "Financial Reporting", "Auditing", "Excel", "Ledger"], experience: ["1+ years", "2+ years", "3+ years", "Accountant", "Finance Officer", "Accounts Officer"], nice: ["ACCA", "ICMA", "CMA", "AGPR", "DDO", "SAP", "Public Sector"], education: ["Bachelor's degree", "Accounting", "Finance", "Commerce", "B.Com", "M.Com", "BCom", "MCom"], credentials: ["ACCA", "ICMA", "CMA", "CPA", "Chartered Accountant"], keywords: ["Cash book", "Vouchers", "Expenditure", "Financial statements", "Audit observations"] },
  58: { title: "Operator (HVAC & Lift)", minExperience: 5, level: 'none',
    required: ["HVAC", "Lift", "Elevator", "DAE", "Maintenance", "Chiller"], experience: ["5+ years", "7+ years", "10+ years", "HVAC Technician", "Lift Operator", "Maintenance Technician"], nice: ["Electrical", "Mechanical", "Facility Management", "Firefighting", "Fire Suppression", "Air Conditioning"], education: ["DAE / Diploma", "DAE", "Electrical", "Mechanical", "Associate Engineer"], credentials: ["TEVTA", "NAVTTC", "Fire safety", "OSHA", "License"], keywords: ["AHU", "Refrigeration", "Compressor", "Preventive maintenance", "Fire fighting"] },
  59: { title: "Manager (Operations - NGT)", minExperience: 10, level: 'bachelor',
    required: ["GIS", "Remote Sensing", "Artificial Intelligence", "Machine Learning", "Data Analysis", "Disaster Management", "Early Warning", "Leadership"], experience: ["10+ years", "12+ years", "15+ years", "Operations Manager", "GIS Manager", "Team Lead"], nice: ["Python", "Dashboard", "Predictive Analytics", "Automation", "Weather", "Environmental", "Project Management"], education: ["Bachelor's degree", "Computer Science", "Information Technology", "Artificial Intelligence", "Data Science", "GIS", "Geoinformatics", "Remote Sensing"], credentials: ["PMP", "Esri", "Google Earth Engine", "Early warning project", "GIS project"], keywords: ["GeoAI", "Situational awareness", "Satellite imagery", "Hazards", "Damage assessment"] },
  60: { title: "Deputy Manager - Logistics (NGT)", minExperience: 4, level: 'bachelor',
    required: ["Logistics", "Supply Chain", "Inventory", "ERP", "WMS", "Dashboard", "Data Analysis", "Automation"], experience: ["4+ years", "6+ years", "9+ years", "Logistics Officer", "Supply Chain Manager", "Warehouse Manager"], nice: ["TMS", "UAT", "GIS", "Power BI", "SQL", "Fleet", "Workflow"], education: ["Bachelor's degree", "Logistics", "Supply Chain", "Industrial Engineering", "Computer Science", "Information Technology", "Data Science", "GIS"], credentials: ["CSCP", "CIPS", "SAP Certified", "ERP implementation", "APICS"], keywords: ["Warehouse", "Transport", "Dispatch", "Replenishment", "Tracking"] },
  61: { title: "Assistant Manager Logistics NGT (Smart Warehousing & Inventory)", minExperience: 0, level: 'bachelor',
    required: ["Warehouse", "Inventory", "Supply Chain", "Logistics", "WMS", "Dashboard", "Data Analysis"], experience: ["1+ years", "2+ years", "3+ years", "Warehouse Officer", "Inventory Controller", "Store Keeper"], nice: ["Barcode", "RFID", "IoT", "CCTV", "AutoCAD", "Power BI", "Demand Forecasting", "ERP"], education: ["Bachelor's degree", "Logistics", "Supply Chain", "Industrial Engineering", "Computer Science", "Information Technology", "Data Science", "Engineering"], credentials: ["CSCP", "APICS", "SAP", "Warehouse management", "Inventory management"], keywords: ["FIFO", "FEFO", "Picking", "Stock", "QR code"] },
  62: { title: "Assistant Manager (Operations Coordination - GRH)", minExperience: 0, level: 'bachelor',
    required: ["Disaster Management", "Coordination", "Contingency", "Emergency Response", "Situation Reports", "Report Writing", "Information Management"], experience: ["1+ years", "2+ years", "3+ years", "Coordination Officer", "Operations Officer", "Emergency Response Officer"], nice: ["PDMA", "DDMA", "GIS", "Excel", "Data Collection", "Humanitarian", "Stakeholder Engagement"], education: ["Bachelor's degree", "Disaster Management", "Development Studies", "International Relations", "IR", "Public Administration", "MPA", "Environmental Sciences"], credentials: ["Sphere", "Contingency planning", "Disaster management certificate", "EOC", "Simulation exercise"], keywords: ["Sitrep", "Response plan", "Preparedness", "Early warning", "Dissemination"] },
  63: { title: "Deputy Manager (Risk Finance - NGT)", minExperience: 4, level: 'bachelor',
    required: ["Risk Finance", "Insurance", "Climate Finance", "FinTech", "Economics", "Financial Modeling", "Risk Management"], experience: ["4+ years", "6+ years", "9+ years", "Risk Analyst", "Insurance", "Climate Finance Specialist"], nice: ["Parametric", "Python", "R", "Excel", "GIS", "Green Climate Fund", "Proposal", "Stakeholder Engagement"], education: ["Bachelor's degree", "Finance", "Economics", "Financial Engineering", "Actuarial Science", "Data Science", "Computational Finance", "Climate Change"], credentials: ["CFA", "FRM", "Actuarial", "GCF", "Parametric insurance"], keywords: ["Catastrophe", "Index-based", "Contingent", "Blended finance", "Reinsurance"] },
  64: { title: "Assistant Manager (Risk Finance - NGT)", minExperience: 0, level: 'bachelor',
    required: ["Finance", "Economics", "Data Analysis", "Python", "R", "Excel", "Risk Finance"], experience: ["1+ years", "2+ years", "3+ years", "Research Assistant", "Financial Analyst", "Data Analyst"], nice: ["GIS", "Remote Sensing", "Insurance", "Climate Finance", "Dashboard", "Data Visualization", "Stata"], education: ["Bachelor's degree", "Finance", "Economics", "Data Science", "Actuarial Science", "Environmental Science", "Environmental Sciences", "Climate Change"], credentials: ["CFA", "FRM", "Coursera", "Stata", "Research project"], keywords: ["Hazards", "Exposure", "Parametric", "Data cleaning", "Econometrics"] },
  65: { title: "Deputy Manager - GRH (Coordination & Mobilization)", minExperience: 4, level: 'bachelor',
    required: ["Mobilization", "Coordination", "Disaster Management", "Project Management", "Stakeholder Engagement", "CSR", "Private Sector"], experience: ["4+ years", "6+ years", "9+ years", "Coordination Officer", "Resource Mobilization Officer", "Partnership Manager"], nice: ["Humanitarian", "Data Collection", "Preparedness", "Partnerships", "Donor", "Policy Development"], education: ["Bachelor's degree", "Project Management", "Disaster Risk Management", "Emergency Management", "Business Studies", "Business Administration", "Public Policy", "Development Studies"], credentials: ["PMP", "Sphere", "CSR project", "Fundraising campaign", "Emergency response"], keywords: ["Corporate social responsibility", "Chamber of commerce", "Development partners", "In-kind", "Fundraising"] },
  66: { title: "Deputy Manager - (NGT)", minExperience: 4, level: 'bachelor',
    required: ["Artificial Intelligence", "Machine Learning", "Dashboard", "Portals", "Data Management", "Project Management", "Disaster Management"], experience: ["4+ years", "6+ years", "9+ years", "Software Engineer", "Data Analyst", "Project Manager"], nice: ["Python", "Power BI", "SQL", "Predictive", "Web Development", "Animation", "Data Governance"], education: ["Bachelor's degree", "Information Technology", "Artificial Intelligence", "Computer Science", "Data Science", "Project Management", "Development Studies", "Software Engineering"], credentials: ["PMP", "Power BI", "AWS Certified", "Dashboard project", "Portal project"], keywords: ["Registry", "CSR", "Decision support", "Platforms", "Interoperability"] },
  67: { title: "Assistant Manager - (NGT Platform & Analytics)", minExperience: 0, level: 'bachelor',
    required: ["Data Analysis", "Visualization", "Dashboard", "SQL", "Python", "Power BI", "NLP"], experience: ["1+ years", "2+ years", "3+ years", "Data Analyst", "BI Developer", "Data Scientist"], nice: ["LLM", "Excel", "Tableau", "Automation", "Disaster Management", "Early Warning"], education: ["Bachelor's degree", "Information Technology", "Artificial Intelligence", "Computer Science", "Data Science", "Project Management", "Development Studies", "Software Engineering"], credentials: ["Microsoft Certified", "Google Data Analytics", "Tableau", "Power BI", "Dashboard project"], keywords: ["Reporting", "Gap analysis", "Datasets", "Analytics", "Insights"] },
  68: { title: "Deputy Manager (UN)", minExperience: 6, level: 'bachelor',
    required: ["GIS", "Spatial Analysis", "Mapping", "Coordination", "Disaster Management", "Knowledge Management", "United Nations"], experience: ["6+ years", "8+ years", "11+ years", "Coordination Officer", "GIS Specialist", "Program Officer"], nice: ["ArcGIS", "QGIS", "Remote Sensing", "Dashboard", "E-Learning", "Artificial Intelligence", "Capacity Building"], education: ["Bachelor's degree", "Development Studies", "Disaster Risk Management", "Earth Sciences", "Earth Science", "Disaster Management", "Geography", "GIS"], credentials: ["Esri", "PMP", "UN training", "GIS project", "Knowledge management"], keywords: ["UN agencies", "UNDP", "UNICEF", "OCHA", "Technical assistance"] },
  69: { title: "Assistant Manager (UN)", minExperience: 0, level: 'bachelor',
    required: ["Coordination", "Database", "Data Analysis", "Dashboard", "Report Writing", "Disaster Management", "Knowledge Management"], experience: ["1+ years", "2+ years", "3+ years", "Coordination Officer", "Data Officer", "Program Assistant"], nice: ["Artificial Intelligence", "Power BI", "Excel", "E-Learning", "United Nations", "Presentations", "GIS"], education: ["Bachelor's degree", "Development Studies", "Disaster Risk Management", "Earth Sciences", "Earth Science", "Disaster Management", "International Relations", "IR"], credentials: ["UN training", "Coursera", "Power BI", "Database project", "E-learning"], keywords: ["UN agencies", "UNDP", "UNICEF", "Focal person", "Knowledge products"] },
  70: { title: "Assistant Manager (I/NGOs)", minExperience: 0, level: 'bachelor',
    required: ["Coordination", "Information Management", "Humanitarian", "Database", "Disaster Management", "NGOs", "Monitoring"], experience: ["1+ years", "2+ years", "3+ years", "Program Officer", "M&E Officer", "Coordination Officer"], nice: ["Artificial Intelligence", "GIS", "Excel", "Power BI", "Data Analysis", "KoboToolbox", "M&E"], education: ["Bachelor's degree", "Development Studies", "International Relations", "IR", "Disaster Risk Management", "Social Sciences", "Social Science", "Public Policy"], credentials: ["Sphere", "PMD Pro", "KoboToolbox", "M&E certificate", "Humanitarian"], keywords: ["INGOs", "Beneficiaries", "Humanitarian assistance", "Donor", "Project monitoring"] },
};

const norm = (s: string) => s.toLowerCase().replace(/[‐-―]/g, '-').replace(/\s+/g, ' ').trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
/** Share of words two titles have in common (0-1), so a slightly renamed post still finds its keywords. */
function titleSimilarity(a: string, b: string): number {
  const A = words(a), B = words(b);
  let n = 0;
  A.forEach((w) => { if (B.has(w)) n++; });
  return A.size + B.size ? (2 * n) / (A.size + B.size) : 0;
}

// words of a job description that say nothing about the job itself
const GENERIC = new Set(('ensure support provide assist assists maintain develop coordinate coordination prepare manage including activities '
  + 'stakeholders operations operational systems system services service information data reports report management planning plans '
  + 'projects project team teams duties tasks perform performance monitor monitoring timely assigned competent ndma pakistan '
  + 'organization organisation field degree qualification university recognized hec preferred based new high key various '
  + 'well day daily within across also other others etc lead leading responsible responsibilities officer staff office').split(' '));
const RANKS = new Set('assistant deputy general manager director officer senior junior head chief post pps bps and of the for'.split(' '));
const MIN_KEYWORDS = 5;
const MAX_KEYWORDS = 12;

/**
 * Keywords for a post that has no list above: its required and nice-to-have skills, the skills its job description
 * names, its screening keywords and the words the description uses at least twice, topped up from the post title.
 * Terms taken from the description keep its spelling ("ArcGIS", not "Arcgis").
 */
export function generateKeywords(job: Pick<Job, 'title' | 'required' | 'nice' | 'keywords' | 'description'>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const k = raw.trim();
    const key = k.toLowerCase();
    if (k.length < 2 || seen.has(key) || GENERIC.has(key)) return;
    seen.add(key);
    out.push(k === key ? k[0].toUpperCase() + k.slice(1) : k);
  };
  const desc = job.description || '';
  const asWritten = (k: string) => new RegExp(`(^|[^A-Za-z0-9])(${esc(k)})(?![A-Za-z0-9])`, 'i').exec(desc)?.[2] || k;
  [...job.required, ...job.nice].forEach(add);
  extractSkills(desc).forEach((k) => add(asWritten(k)));
  job.keywords.forEach(add);
  autoKeywords(desc, [...out]).forEach((k) => add(asWritten(k))); // words of keywords already taken are left out
  if (out.length < MIN_KEYWORDS) job.title.split(/[^A-Za-z0-9&]+/).filter((w) => w.length > 2 && !RANKS.has(w.toLowerCase())).forEach(add);
  return out.slice(0, MAX_KEYWORDS);
}

export interface PostKeywords {
  rows: { key: RowKey; label: string; hint: string; entries: string[] }[];
  /** the announcement's experience and education requirement, when the post is one of its posts */
  facts: string;
  generated: boolean;
}

const EDU_TEXT: Record<Level, string> = { none: 'a DAE diploma', bachelor: 'a BS degree', master: "a Master's degree", phd: 'a PhD' };
const LEVEL_ENTRY: Record<EduReq, string> = { none: 'DAE / Diploma', fsc: 'F.Sc', fa: 'FA', dae: 'DAE / Diploma', bsc: 'B.Sc', ba: 'BA', bachelor: 'BS', master: "Master's degree", phd: 'PhD' };
const yearsEntries = (min: number) => (min > 0 ? [min, min + 2, min + 5] : [1, 2, 3]).map((n) => `${n}+ years`);

/** A post's entries for every scoring criterion: from its job description in the announcement, else from the post itself. */
export function jdKeywordsFor(job: Job): PostKeywords {
  const ad = job.postId ? ANNOUNCEMENT_2026_10[job.postId] : undefined;
  if (ad && titleSimilarity(ad.title, job.title) >= 0.6) {
    const exp = ad.minExperience ? `${ad.minExperience}+ years of experience` : 'no minimum experience';
    return { rows: ROWS.map((r) => ({ ...r, entries: ad[r.key] })), facts: `The announcement asks for ${exp} and ${EDU_TEXT[ad.level]}.`, generated: false };
  }
  const own: Record<RowKey, string[]> = {
    required: job.required, nice: job.nice, experience: yearsEntries(job.minExperience || 0),
    education: job.education && job.education !== 'none' ? [LEVEL_ENTRY[job.education]] : [], credentials: [],
    keywords: generateKeywords({ ...job, required: [], nice: [] }).slice(0, 5),
  };
  return { rows: ROWS.map((r) => ({ ...r, entries: own[r.key] })), facts: '', generated: true };
}

/** "20 years", "4+ yrs", "5 years experience": at least that many years of experience; anything else: null. */
export function yearsOf(entry: string): number | null {
  const m = /^\s*(?:at least\s*|min(?:imum)?\.?\s*)?(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\b/i.exec(entry);
  return m ? Number(m[1]) : null;
}
/** "Bachelor's degree", "BS", "BA", "Masters", "MS", "PhD", "F.Sc", "FA", "DAE / Diploma": that education level or higher; anything else: null. */
export function levelOf(entry: string): number | null {
  const t = entry.trim().toLowerCase();
  if (/^(ph\.?\s?d|doctor)/.test(t)) return 4;
  if (/^(master|ms\b|m\.?\s?sc|mphil|m\.?\s?phil|mba\b)/.test(t)) return 3;
  if (/^(bachelor|bs\b|b\.?\s?sc|b\.?\s?a\b|be\b|bba\b|graduat)/.test(t)) return 2;
  if (/^(dae|diploma|f\.?\s?sc|f\.?\s?a\b|intermediate|hssc)/.test(t)) return 1;
  return null;
}

/**
 * Whether a candidate meets one entry of a row: a number of years is checked against their experience, a degree level
 * against their education, and anything else is looked up in their CV.
 */
export function matchesEntry(c: Candidate, row: RowKey, entry: string): boolean {
  if (row === 'experience') { const y = yearsOf(entry); if (y !== null) return c.parsed.experienceYears >= y; }
  if (row === 'education') { const l = levelOf(entry); if (l !== null) return c.parsed.education.level >= l; }
  return mentions(c, entry);
}

const patterns = new Map<string, RegExp>();

/**
 * Whole words only, so "tender" never matches "Gender". A plural counts ("Tender" finds "tenders", "Beneficiary" finds
 * "beneficiaries"), as do the usual spelling variants: "helpdesk" = "help desk" = "help-desk", "mobilisation" =
 * "mobilization", "modelling" = "modeling", "centre" = "center".
 */
function pattern(term: string): RegExp {
  const t = norm(term);
  let re = patterns.get(t);
  if (!re) {
    let body = t.split(/[\s-]+/).map(esc).join('[\\s-]?')
      .replace(/i[sz]ation/g, 'i[sz]ation')
      .replace(/modell?ing/g, 'modell?ing')
      .replace(/cent(?:er|re)/g, 'cent(?:er|re)');
    body = /[^aeiou]y$/.test(t) ? `${body.slice(0, -1)}(?:y|ies)` : `${body}(?:s|es)?`;
    re = new RegExp(`(^|[^a-z0-9+#])${body}($|[^a-z0-9+#])`);
    patterns.set(t, re);
  }
  return re;
}

/**
 * Whether a candidate's CV mentions the keyword. A skill the skill list knows by exactly this name also counts its
 * other names (GIS: geospatial, geographic information system); any other keyword must appear as written.
 */
export function mentions(c: Candidate, keyword: string): boolean {
  const idx = candidateIndex(c);
  const k = norm(keyword);
  return TAXONOMY[k] ? matchSkill(idx, k).kind === 'exact' : pattern(k).test(idx.text);
}

export interface TermGroup { label: string; items: string[] }

/**
 * Pick-list terms for the post form's skill and keyword boxes, all taken from job descriptions: first what the post's
 * own description (as typed so far) names, then the keywords of the announcement's job descriptions (the post's own
 * and the most similarly titled posts first), then the standard skill list. Terms are listed once, in the first group.
 */
const core = (t: string) => t.split(/[^A-Za-z0-9&]+/).filter((w) => w && !RANKS.has(w.toLowerCase())).join(' ');
export function termSuggestions(title: string, description: string): TermGroup[] {
  const seen = new Set<string>();
  const fresh = (list: string[]) => list.filter((t) => { const k = t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const own = description.trim() ? fresh(generateKeywords({ title, required: [], nice: [], keywords: [], description })) : [];
  const ads = Object.values(ANNOUNCEMENT_2026_10)
    .map((a) => ({ a, sim: titleSimilarity(core(a.title), core(title)) })) // rank words alone ("Assistant Manager") make no post similar
    .sort((x, y) => y.sim - x.sim);
  const similar = fresh(ads.filter((x) => x.sim >= 0.3).flatMap((x) => x.a.keywords));
  const other = fresh(ads.filter((x) => x.sim < 0.3).flatMap((x) => x.a.keywords));
  const standard = fresh(Object.keys(TAXONOMY).map(displayName));
  return [
    { label: 'From this post’s description', items: own },
    { label: 'From similar posts’ job descriptions', items: similar },
    { label: 'From other job descriptions', items: other },
    { label: 'Standard skills', items: standard },
  ].filter((g) => g.items.length);
}
