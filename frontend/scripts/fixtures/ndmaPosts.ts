// Sample NDMA posts used only by the engine/weightage test scripts (the app never hard-codes posts: HR creates them
// under job advertisements).
import type { JobPreset } from '../../src/lib/jobData.ts';
import type { EduReq } from '../../src/lib/types.ts';

const t = (title: string, minExperience: number, required: string[], nice: string[], education: EduReq, keywords: string[], description: string): JobPreset => ({ title, minExperience, required, nice, education, keywords, description });

const ndmaDesc = (scale: string, age: number, qual: string, extra: string) =>
  `NDMA ${scale}. Maximum age ${age} years. Qualification: ${qual}. ${extra}`;

const B16 = "Bachelor's degree (16 years education) in a relevant discipline";
const M18 = "Master's degree (18 years education) in a relevant discipline";

export const SAMPLE_NDMA_POSTS: JobPreset[] = [
  t('Manager AI & Data Intelligence', 8, ['Machine Learning', 'Python', 'Data Analysis', 'Deep Learning', 'Disaster Management'], ['GIS', 'Cloud', 'Leadership', 'LLM'], 'master', ['risk intelligence', 'early warning', 'analytics'], ndmaDesc('Pay Scale PPS-09', 40, M18, 'Leads AI/ML and data intelligence for national disaster risk analytics and early warning.')),
  t('Manager Smart Sensing, IoT & Communications', 8, ['IoT', 'Embedded Systems', 'Wireless Networks', 'MQTT', 'Networking'], ['LoRa', 'SCADA', 'Edge Computing', 'Leadership'], 'master', ['sensor', 'telemetry', 'communications'], ndmaDesc('Pay Scale PPS-09', 40, M18, 'Leads smart sensing networks, IoT infrastructure and field communications.')),
  t('Manager Digital Twins & Immersive Technologies', 8, ['Digital Twin', 'Simulation', 'Unity', 'XR', 'GIS'], ['Unreal Engine', 'Machine Learning', 'Leadership'], 'master', ['immersive', 'virtual infrastructure', '3d'], ndmaDesc('Pay Scale PPS-09', 40, M18, 'Leads digital twin, simulation and immersive technology programmes.')),
  t('Deputy Manager AI Forecasting & Risk Intelligence', 5, ['Machine Learning', 'Python', 'Time Series', 'Data Analysis', 'Statistics'], ['GIS', 'Deep Learning', 'Hydrology'], 'master', ['forecasting', 'risk', 'flood'], ndmaDesc('Pay Scale PPS-08', 38, M18, 'Builds forecasting models and risk intelligence products.')),
  t('Deputy Manager IoT, Embedded Systems & M2M', 5, ['IoT', 'Embedded Systems', 'C', 'Microcontrollers', 'M2M'], ['MQTT', 'LoRa', 'Linux', 'Networking'], 'bachelor', ['firmware', 'sensor', 'gateway'], ndmaDesc('Pay Scale PPS-08', 38, B16, 'Designs embedded devices and M2M connectivity for field deployments.')),
  t('Deputy Manager Digital Twins, XR & Virtual Infrastructure', 5, ['Digital Twin', 'Unity', 'XR', 'Simulation', '3D'], ['Unreal Engine', 'GIS', 'C#'], 'bachelor', ['virtual', 'visualization'], ndmaDesc('Pay Scale PPS-08', 38, B16, 'Builds digital twins and XR experiences for infrastructure and disaster scenarios.')),
  t('Assistant Manager AI & Machine Learning', 3, ['Machine Learning', 'Python', 'TensorFlow', 'Deep Learning', 'Pandas'], ['PyTorch', 'NLP', 'Computer Vision', 'Docker'], 'bachelor', ['model', 'training'], ndmaDesc('Pay Scale PPS-07', 35, B16, 'Develops and deploys machine learning models for disaster analytics.')),
  t('Assistant Manager Data Analytics & Decision Support', 3, ['Data Analysis', 'SQL', 'Python', 'Power BI', 'Statistics'], ['Tableau', 'Excel', 'ETL'], 'bachelor', ['dashboard', 'decision support'], ndmaDesc('Pay Scale PPS-07', 35, B16, 'Builds analytics dashboards and decision-support tools.')),
  t('Assistant Manager Geospatial AI & Digital Basin Intelligence', 3, ['GIS', 'ArcGIS', 'Remote Sensing', 'Python', 'Machine Learning'], ['QGIS', 'Hydrology', 'Deep Learning'], 'bachelor', ['basin', 'geospatial', 'flood mapping'], ndmaDesc('Pay Scale PPS-07', 35, B16, 'Applies geospatial AI to river basin monitoring and flood intelligence.')),
  t('Assistant Manager IoT Systems', 3, ['IoT', 'Embedded Systems', 'MQTT', 'Networking', 'Python'], ['LoRa', 'Raspberry Pi', 'Linux'], 'bachelor', ['sensor', 'gateway', 'telemetry'], ndmaDesc('Pay Scale PPS-07', 35, B16, 'Deploys and maintains IoT sensor systems.')),
  t('Assistant Manager Embedded Systems & Edge Computing', 3, ['Embedded Systems', 'C', 'C++', 'Microcontrollers', 'Edge Computing'], ['Linux', 'Raspberry Pi', 'IoT', 'TensorFlow'], 'bachelor', ['firmware', 'real-time', 'edge'], ndmaDesc('Pay Scale PPS-07', 35, B16, 'Develops firmware and edge computing solutions.')),
  t('Assistant Manager Wireless Networks & M2M', 3, ['Wireless Networks', 'M2M', 'Networking', 'LoRa', 'IoT'], ['MQTT', 'Linux', 'SCADA'], 'bachelor', ['radio', 'connectivity', 'gateway'], ndmaDesc('Pay Scale PPS-07', 35, B16, 'Designs wireless and M2M networks for remote monitoring.')),
  t('Assistant Manager Digital Twins & Simulation', 3, ['Digital Twin', 'Simulation', 'Python', 'MATLAB', 'GIS'], ['Unity', 'Machine Learning'], 'bachelor', ['modelling', 'scenario'], ndmaDesc('Pay Scale PPS-07', 35, B16, 'Builds digital twins and simulations of hazards and infrastructure.')),
  t('Assistant Manager Virtual Sensors & Smart Hydrology', 3, ['Hydrology', 'Machine Learning', 'Python', 'IoT', 'Data Analysis'], ['GIS', 'Remote Sensing', 'Time Series'], 'bachelor', ['virtual sensor', 'streamflow', 'rainfall'], ndmaDesc('Pay Scale PPS-07', 35, B16, 'Develops virtual sensors and smart hydrology analytics.')),
  t('Assistant Manager XR (VR/AR/MR) & Disaster Visualization', 3, ['XR', 'Unity', 'C#', 'Simulation', 'Disaster Management'], ['Unreal Engine', 'GIS', 'Digital Twin'], 'bachelor', ['visualization', 'immersive', 'training'], ndmaDesc('Pay Scale PPS-07', 35, B16, 'Creates XR experiences for disaster visualization and training.')),
];
