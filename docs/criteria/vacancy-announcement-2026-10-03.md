# Screening criteria for the 33 posts of the NDMA Vacancy Announcement

Announced 3 Oct 2026, closed 17 Oct 2026 · 5,659 applications · prepared 24 Nov 2026 from the announcement PDF.

One section per post, with a value for every setting in the post's screening criteria (**Job Advertisements → post → Edit**). Each list is comma-separated and can be pasted into its field as it is. The same values are in `vacancy-announcement-2026-10-03.json` next to this file.

## How the terms were chosen

- Every term comes from the post's qualification, skills or duties in the announcement, written the way applicants write it.
- Each term was checked against the applications already received. Spellings applicants don't use were swapped (HEC-RAS, for example, is always hyphenated). A term no application mentions was kept only when it is the core of the post: it lowers every applicant's score by the same amount, so it doesn't change the ranking.
- **Required** and **nice-to-have skills** also match synonyms: *Disaster Management* also matches DRR and disaster risk reduction, and *GIS* gives half credit for ArcGIS. **Screening keywords** match the exact words.
- A single word of six letters or more also matches words one letter away. Some obvious words therefore give false matches and were avoided: *tender* matches "Gender" (on every form), *advances* matches "advanced", *donors* matches "Honors", *matrix* matches "Matric", *portal* matches "postal", *routing* matches "routine", *hazard* matches "Hazara".
- **Accepted degree subjects** match a degree only when the subject's exact words appear in it, so the lists include abbreviations and both singular and plural forms (IR, MPA, BBA, B.Com, Social Science / Social Sciences). Subjects beyond the announcement's own list are named under each post.
- Saving degree subjects hides nobody. Only **Check degrees → apply** marks applicants not eligible. The *Check degrees* line under each post says how many it would mark; run Check degrees without applying first to see their names.

## Fix these first

1. **Assistant Manager (IT Ops)**: the degree list has two typos ("Computer Engine", "Software Engineeringering") and is missing AI, which the announcement lists. *Check degrees* was applied with it, so **26 Software Engineering and 3 AI graduates are marked not eligible** and hidden. The list below fixes it.
2. **Criteria from the wrong post.** Deputy Manager – GRH (Coordination & Mobilization) carries Python, R and Excel; Deputy Manager – (NGT) carries the GRH terms (mobilization, coordination); Assistant Manager – (NGT Platform & Analytics) carries the Deputy Manager's skills and a 6-year minimum the announcement doesn't set. Smaller strays: *Power BI* on Water Resources, *ArcGIS* on AI & Computer Vision, *Testing* on Operations Coordination – GRH.
3. **Experience minimums.** The posts use the top of each range (12, 6 and 18 years); the announcement's ranges start at 10, 4 and 16. The values below use the lower figure. Keep the current ones if that was a deliberate choice.
4. **Education.** Manager Construction Engineers Management is set to Bachelor, but the announcement asks for an MS (→ Master). Operator (HVAC & Lift) is set to Bachelor, but asks for a DAE, which is a diploma (→ None).
5. **Cut-off degree names.** The CV parser cuts a degree subject at the letters "at" (Business Administr*ation*, Geographic Inform*ation*), and those cut-off names pre-fill the application form. 123 applications carry one (74 "Business Administr", 32 "Public Administr", 7 "Geographic Inform"). The subject lists below include those cut-off forms so these applicants aren't wrongly failed. The bug is in `frontend/src/lib/parser.ts`, line 231.

## Summary

| # | Post | Min. experience | Education | Subjects | Required | Nice-to-have | Keywords |
|---|---|---|---|---|---|---|---|
| 1 | Manager Construction Engineers Management | 10 (now 12) | Master (now Bachelor) | 5 | 6 | 5 | 10 |
| 2 | Manager Construction Engineering & Resilience Management | 10 (now 12) | Master | 5 | 7 | 8 | 10 |
| 3 | Deputy Manager - Water Resources & Flood Resilience | 4 (now 6) | Master | 6 | 7 | 8 | 11 |
| 4 | Deputy Manager - AI & Computer Vision | 4 (now 6) | Master | 5 | 7 | 7 | 10 |
| 5 | Assistant Manager - BIM & Digital Infrastructure | 0 | Bachelor | 5 | 6 | 7 | 10 |
| 6 | General Manager (IT) | 16 (now 18) | Master | 5 | 7 | 7 | 10 |
| 7 | Assistant Manager (System Admin) | 0 | Bachelor | 5 | 7 | 7 | 11 |
| 8 | Assistant Manager (IT Ops) | 0 | Bachelor | 6 | 6 | 7 | 10 |
| 9 | Assistant Manager (NWs & Comm) | 0 | Bachelor | 7 | 7 | 7 | 10 |
| 10 | Assistant Manager AI Dev Ops | 0 | Bachelor | 5 | 9 | 8 | 10 |
| 11 | Deputy Manager (Broadcast Operations & Playout) | 4 (now 6) | Bachelor | 18 | 7 | 8 | 10 |
| 12 | Assistant Manager (Graphic, Animation and Visualization) | 0 | Bachelor | 20 | 7 | 8 | 10 |
| 13 | Deputy Manager (Emerging Technologies & Innovation) | 4 (now 6) | Bachelor | 9 | 7 | 7 | 10 |
| 14 | Assistant Manager (Artificial Intelligence & Data Science) | 0 | Bachelor | 7 | 9 | 8 | 10 |
| 15 | Assistant Manager (Humanitarian Coordination & Partnerships) | 0 | Bachelor | 19 | 7 | 6 | 9 |
| 16 | Manager - (NGT) | 10 (now 12) | Bachelor | 7 | 8 | 7 | 10 |
| 17 | Deputy Manager (NGT) | 4 (now 6) | Bachelor | 14 | 7 | 7 | 8 |
| 18 | Assistant Manager - (NGT) | 0 | Bachelor | 13 | 7 | 7 | 10 |
| 19 | Assistant Manager (Procurement) | 0 | Bachelor | 12 | 7 | 7 | 10 |
| 20 | Assistant Manager (Finance/ PPS - 7) | 0 | Bachelor | 10 | 7 | 7 | 10 |
| 21 | Operator (HVAC & Lift) | 5 | None (now Bachelor) | any | 6 | 6 | 10 |
| 22 | Manager (Operations - NGT) | 10 (now 12) | Bachelor | 12 | 8 | 7 | 10 |
| 23 | Deputy Manager - Logistics (NGT) | 4 (now 6) | Bachelor | 16 | 8 | 7 | 10 |
| 24 | Assistant Manager Logistics NGT (Smart Warehousing & Inventory) | 0 | Bachelor | 12 | 7 | 8 | 10 |
| 25 | Assistant Manager (Operations Coordination - GRH) | 0 | Bachelor | 21 | 7 | 7 | 10 |
| 26 | Deputy Manager (Risk Finance - NGT) | 4 (now 6) | Bachelor | 8 | 7 | 8 | 10 |
| 27 | Assistant Manager (Risk Finance - NGT) | 0 | Bachelor | 8 | 7 | 7 | 10 |
| 28 | Deputy Manager - GRH (Coordination & Mobilization) | 4 (now 6) | Bachelor | 11 | 7 | 6 | 10 |
| 29 | Deputy Manager - (NGT) | 4 (now 6) | Bachelor | 7 | 7 | 7 | 10 |
| 30 | Assistant Manager - (NGT Platform & Analytics) | 0 (now 6) | Bachelor | 7 | 7 | 6 | 7 |
| 31 | Deputy Manager (UN) | 6 | Bachelor | 11 | 7 | 7 | 12 |
| 32 | Assistant Manager (UN) | 0 | Bachelor | 9 | 7 | 7 | 13 |
| 33 | Assistant Manager (I/NGOs) | 0 | Bachelor | 16 | 7 | 7 | 10 |

## Posts

### 1. Manager Construction Engineers Management

PPS-09 · 1 vacancy · age 34-45 · 46 applications · post id 38

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 10 | 12 |
| Education | Master | Bachelor |
| Accepted degree subjects | Construction Engineering Management, Construction Management, Construction Engineering, Contract Management, Project Management | any subject |
| Required skills | Civil Engineering, Construction Management, Project Management, Contract Management, Infrastructure, Scheduling | Disaster Management, Project Management |
| Nice-to-have skills | Disaster Management, Primavera, AutoCAD, FIDIC, PEC | — |
| Screening keywords | reconstruction, rehabilitation, damage assessment, cost estimation, quality control, progress monitoring, boq, site supervision, feasibility, resilience | — |

- *Check degrees → apply* with this list would mark **38 of 46** applicants not eligible.
- The announcement asks for a BS in Civil Engineering **and** an MS, so education is Master. With Master selected, degree subjects are checked against Master's degrees only; the BS Civil Engineering requirement is covered by the *Civil Engineering* required skill.

### 2. Manager Construction Engineering & Resilience Management

PPS-09 · 1 vacancy · age 34-45 · 23 applications · post id 39

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 10 | 12 |
| Education | Master | Master |
| Accepted degree subjects | Construction Engineering Management, Contract Management, Construction Management, Construction Engineering, Project Management | any subject |
| Required skills | Construction Management, Project Management, Contract Management, Disaster Management, Structural, Infrastructure, Leadership | Simulation, Disaster Management, Project Management |
| Nice-to-have skills | BIM, Revit, Navisworks, AutoCAD, Primavera, Civil 3D, Power BI, Technical Writing | — |
| Screening keywords | resilience, simulation, design review, risk assessment, seismic, retrofitting, reconstruction, etabs, climate, digital | — |

- Subjects added beyond the announcement: Project Management.
- *Check degrees → apply* with this list would mark **18 of 23** applicants not eligible.
- Not found in any application: BIM, Revit, simulation.
- BIM, Revit and simulation are in the duties but appear in none of the 23 applications, so they sit under nice-to-have and keywords rather than required skills.

### 3. Deputy Manager - Water Resources & Flood Resilience

PPS-08 · 1 vacancy · age 26-33 · 38 applications · post id 40

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 4 | 6 |
| Education | Master | Master |
| Accepted degree subjects | Water Resources, Water Resource, Hydrology, Hydraulics, Hydraulic Engineering, Irrigation | any subject |
| Required skills | Hydrology, Hydraulics, HEC-RAS, HEC-HMS, GIS, Drainage, Watershed | Power Bi, Hydrology |
| Nice-to-have skills | SWMM, ArcGIS, QGIS, AutoCAD, Civil 3D, MIKE FLOOD, Earth Engine, Remote Sensing | — |
| Screening keywords | floods, flood risk, modelling, groundwater, dam, barrages, culverts, irrigation, climate resilience, recharge, inundation | — |

- Subjects added beyond the announcement: Hydrology, Hydraulics, Hydraulic Engineering, Irrigation.
- *Check degrees → apply* with this list would mark **32 of 38** applicants not eligible.
- Not found in any application: SWMM, MIKE FLOOD.
- The current *Power BI* came from the previous post's tool list. HEC-RAS and HEC-HMS are written with the hyphen in every application that mentions them.

### 4. Deputy Manager - AI & Computer Vision

PPS-08 · 1 vacancy · age 26-33 · 41 applications · post id 41

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 4 | 6 |
| Education | Master | Master |
| Accepted degree subjects | Artificial Intelligence, Machine Learning, Computer Vision, Data Science, Computer Science | any subject |
| Required skills | Deep Learning, Computer Vision, Object Detection, Segmentation, NLP, Python, PyTorch | Deep Learning, Artificial Intelligence, NLP, Computer Vision, Arcgis, Disaster Management |
| Nice-to-have skills | TensorFlow, YOLO, Hugging Face, FastAPI, Docker, Git, CUDA | — |
| Screening keywords | image classification, opencv, imagery, deployment, cnn, transformers, api, early warning, decision support, drones | — |

- Subjects added beyond the announcement: Machine Learning, Computer Vision, Data Science, Computer Science.
- *Check degrees → apply* with this list would mark **22 of 41** applicants not eligible.
- Not found in any application: CUDA.
- The current *ArcGIS* and *Disaster Management* came from neighbouring rows of the announcement. It says "MS AI or equivalent"; the added subjects are the usual equivalents.

### 5. Assistant Manager - BIM & Digital Infrastructure

PPS-07 · 1 vacancy · age 22-28 · 219 applications · post id 42

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Architecture, Architectural, B.Arch, Civil Engineering, Construction | any subject |
| Required skills | BIM, Revit, Navisworks, Clash Detection, AutoCAD, Digital Twin | Digital Twin |
| Nice-to-have skills | Civil 3D, BIM 360, InfraWorks, Dynamo, Synchro, Autodesk Certified, ISO 19650 | — |
| Screening keywords | take-off, design coordination, multidisciplinary, asset information, mep, lod, 4d, 3d modeling, as-built, shop drawings | — |

- Subjects added beyond the announcement: Civil Engineering, Construction.
- *Check degrees → apply* with this list would mark **193 of 219** applicants not eligible.
- The BIM certification the announcement asks for can't be read from the degree; *Autodesk Certified* and *ISO 19650* cover it under nice-to-have. Remove Civil Engineering and Construction from the subjects to accept Architecture only.

### 6. General Manager (IT)

PPS-09 · 1 vacancy · age 45-57 · 22 applications · post id 43

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 16 | 18 |
| Education | Master | Master |
| Accepted degree subjects | Computer Science, Software Engineering, Information Technology, Computer Engineering, Computer Networking | any subject |
| Required skills | IT Infrastructure, Networking, Network Security, Disaster Recovery, IT Strategy, Project Management, Leadership | network |
| Nice-to-have skills | Helpdesk, Data Center, Virtualization, ITIL, ISO 27001, Information Security, Cloud | — |
| Screening keywords | roadmap, hardware, servers, security policy, governance, it operations, digital transformation, backup, software development, it policies | — |

- Subjects added beyond the announcement: Information Technology, Computer Engineering, Computer Networking.
- *Check degrees → apply* with this list would mark **5 of 22** applicants not eligible.
- The announcement names only Computer Science and Software Engineering.

### 7. Assistant Manager (System Admin)

PPS-07 · 1 vacancy · age 22-28 · 378 applications · post id 44

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Computer Science, Information Technology, Software Engineering, Computer Engineering, Computer Networking | any subject |
| Required skills | Windows Server, Active Directory, DNS, Virtualization, Networking, Troubleshooting, Backup | servers, desktops, system, install, configure |
| Nice-to-have skills | VMware, Hyper-V, Linux, Hardware, CCNA, Video Wall, Zoom | — |
| Screening keywords | system administration, servers, desktop, group policy, dhcp, monitoring, domain, video conferencing, smd, technical support, uptime | — |

- Subjects added beyond the announcement: Software Engineering, Computer Engineering, Computer Networking.
- *Check degrees → apply* with this list would mark **176 of 378** applicants not eligible.
- The announcement names Computer Science and IT; the added subjects match the list HR already uses on Assistant Manager (IT Ops).

### 8. Assistant Manager (IT Ops)

PPS-07 · 1 vacancy · age 22-28 · 356 applications · post id 45

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Computer Science, Artificial Intelligence, Information Technology, Software Engineering, Computer Engineering, Computer Networking | computer networking, computer science, Information Technology, Computer Engine, Computer System Engineering, Software Engineeringering |
| Required skills | Technical Support, Troubleshooting, Hardware, Networking, Windows, Maintenance | support, systems, servers, provide, assistance, operations |
| Nice-to-have skills | Video Conferencing, Video Wall, SMD, Zoom, Audio, CCNA, Mobile App | — |
| Screening keywords | it operations, help desk, desktop, monitoring, printers, it support, installation, lan, displays, multimedia | — |

- Kept from HR's current list (beyond the announcement), spelling fixed: Software Engineering, Computer Engineering, Computer Networking.
- *Check degrees → apply* with this list would mark **110 of 356** applicants not eligible.
- **Fixes the current subject list:** "Computer Engine" and "Software Engineeringering" match no degree, and AI (named in the announcement) is missing. *Check degrees* was applied with the old list and marked 134 applicants not eligible; applying it again with this list clears 29 of them (26 Software Engineering, 3 AI graduates).

### 9. Assistant Manager (NWs & Comm)

PPS-07 · 1 vacancy · age 22-28 · 211 applications · post id 46

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Computer Science, Computer Networks, Information Technology, Computer Networking, Telecommunication, Computer Engineering, Software Engineering | any subject |
| Required skills | Networking, Routers, Switching, Firewall, VPN, Network Security, VoIP | networks, traffic management |
| Nice-to-have skills | CCNA, CCNP, Cisco, Cybersecurity, Video Conferencing, Patch Management, NMS | — |
| Screening keywords | ospf, bgp, vlan, lan, wan, isp, qos, network monitoring, antivirus, pabx | — |

- Subjects added beyond the announcement: Telecommunication, Computer Engineering, Software Engineering.
- *Check degrees → apply* with this list would mark **107 of 211** applicants not eligible.
- Not found in any application: pabx.
- *Routers* is used instead of *Routing*, which also matches "routine".

### 10. Assistant Manager AI Dev Ops

PPS-07 · 1 vacancy · age 22-28 · 227 applications · post id 47

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Artificial Intelligence, Computer Science, Software Engineering, Data Science, Information Technology | any subject |
| Required skills | Python, Machine Learning, MLOps, DevOps, Docker, CI/CD, SQL, REST API, LLM | Python, SQL, Rest Api, Machine Learning, Artificial Intelligence, LLM, Data Science, Docker, Kubernetes, CI/CD |
| Nice-to-have skills | Kubernetes, Git, Linux, MLflow, RAG, AWS, Azure, PyTorch | — |
| Screening keywords | pipelines, deployment, generative ai, real-time, forecasting, early warning, monitoring, langchain, fastapi, tensorflow | — |

- *Check degrees → apply* with this list would mark **60 of 227** applicants not eligible.
- The current skills were already a good fit. Kubernetes moves to nice-to-have; MLOps and DevOps, the core of the post, are added.

### 11. Deputy Manager (Broadcast Operations & Playout)

PPS-08 · 1 vacancy · age 26-33 · 44 applications · post id 48

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 4 | 6 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Mass Communication, Information Technology, Computer Science, Social Sciences, Social Science, Communication, Communications, Media, Journalism, Sociology, Political Science, Economics, Anthropology, Psychology, Social Work, Gender Studies, Peace and Conflict Studies, Software Engineering | any subject |
| Required skills | Broadcast, MCR, Playout, Transmission, Live Streaming, Production, Television | Communication, Broadcast |
| Nice-to-have skills | OTT, PCR, Control Room, Outside Broadcast, Encoding, Ingest, vMix, Video Editing | — |
| Screening keywords | broadcasting, tv, channel, on-air, newsroom, live, studio, scheduling, satellite, news | — |

- Subjects added beyond the announcement: Communication, Communications, Media, Journalism, Sociology, Political Science, Economics, Anthropology, Psychology, Social Work, Gender Studies, Peace and Conflict Studies, Software Engineering.
- *Check degrees → apply* with this list would mark **21 of 44** applicants not eligible.
- Not found in any application: Live Streaming, OTT, Outside Broadcast, Encoding, Ingest, vMix.
- Most of the announcement's engineering terms (playout, encoding, live streaming, OTT, ingest) appear in few or none of the 44 applications. They are kept because they define the post, next to broadcast words applicants do use (MCR, transmission, on-air, newsroom).

### 12. Assistant Manager (Graphic, Animation and Visualization)

PPS-07 · 1 vacancy · age 22-28 · 168 applications · post id 49

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Mass Communication, Information Technology, Computer Science, Social Sciences, Social Science, Communication, Media, Graphic Design, Animation, Multimedia, Fine Arts, Sociology, Political Science, Economics, Anthropology, Psychology, Social Work, Gender Studies, Peace and Conflict Studies, Software Engineering | any subject |
| Required skills | Motion Graphics, Animation, Graphic Design, Infographics, VFX, Compositing, Video Editing | Communication |
| Nice-to-have skills | After Effects, Premiere, Photoshop, Illustrator, Blender, Cinema 4D, Maya, Storyboarding | — |
| Screening keywords | keyframe, lower thirds, branding, typography, explainers, data visualization, broadcast, 3d, visual identity, rendering | — |

- Subjects added beyond the announcement: Communication, Media, Graphic Design, Animation, Multimedia, Fine Arts, Sociology, Political Science, Economics, Anthropology, Psychology, Social Work, Gender Studies, Peace and Conflict Studies, Software Engineering.
- *Check degrees → apply* with this list would mark **81 of 168** applicants not eligible.
- Not found in any application: Cinema 4D, lower thirds.
- *Animation* also matches "animations". Canva appears in many applications but is not in the announcement, so it is left out.

### 13. Deputy Manager (Emerging Technologies & Innovation)

PPS-08 · 1 vacancy · age 26-33 · 55 applications · post id 50

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 4 | 6 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Computer Science, Artificial Intelligence, Data Science, Software Engineering, Computer Engineering, Information Technology, Robotics, Geoinformatics, Geo Informatics | any subject |
| Required skills | Artificial Intelligence, Machine Learning, IoT, Digital Twin, Robotics, Research, Digital Transformation | Machine Learning, Artificial Intelligence, Data Science, IOT, Digital Twin, Disaster Management, Research |
| Nice-to-have skills | Disaster Management, UAV, Cloud, Data Science, Automation, GIS, Climate Change | — |
| Screening keywords | prototype, pilot, innovation, roadmap, use cases, startups, interoperability, emerging technologies, decision support, partnerships | — |

- *Check degrees → apply* with this list would mark **24 of 55** applicants not eligible.

### 14. Assistant Manager (Artificial Intelligence & Data Science)

PPS-07 · 1 vacancy · age 22-28 · 266 applications · post id 51

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Artificial Intelligence, Data Science, Computer Science, Software Engineering, Statistics, Computational Science, Computational Sciences | any subject |
| Required skills | Python, Machine Learning, Artificial Intelligence, Data Science, Data Analysis, LLM, NLP, SQL, Statistics | Python, Machine Learning, Artificial Intelligence, LLM, Data Science, Data Analysis, Statistics |
| Nice-to-have skills | RAG, Deep Learning, Computer Vision, Power BI, Pandas, GIS, Time Series, REST API | — |
| Screening keywords | predictive, dashboards, data engineering, validation, data quality, governance, prototype, chatbot, climate, geospatial | — |

- *Check degrees → apply* with this list would mark **91 of 266** applicants not eligible.

### 15. Assistant Manager (Humanitarian Coordination & Partnerships)

PPS-07 · 1 vacancy · age 22-28 · 407 applications · post id 52

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Disaster Management, International Relations, IR, Humanitarian, Development Studies, Public Administration, MPA, Social Sciences, Social Science, Public Administr, Disaster Risk Management, Sociology, Political Science, Economics, Anthropology, Psychology, Social Work, Gender Studies, Peace and Conflict Studies | any subject |
| Required skills | Humanitarian, Coordination, Stakeholder Engagement, Disaster Management, Emergency Response, Partnerships, Report Writing | Disaster Management |
| Nice-to-have skills | United Nations, NGOs, Donor, Development Cooperation, Workshops, Relief | — |
| Screening keywords | development partners, situation reports, minutes, delegations, resilience, database, mou, follow-up, liaison | — |

- Subjects added beyond the announcement: Disaster Risk Management, Sociology, Political Science, Economics, Anthropology, Psychology, Social Work, Gender Studies, Peace and Conflict Studies.
- *Check degrees → apply* with this list would mark **250 of 407** applicants not eligible.
- *Donor* is used instead of *Donors*, which also matches "Honors" in degree names. The custom scoring weightage on this post is not touched.

### 16. Manager - (NGT)

PPS-09 · 1 vacancy · age 34-45 · 24 applications · post id 53

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 10 | 12 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Data Science, Climate Change, Environmental Sciences, Environmental Science, Computer Science, Earth Sciences, Earth Science | any subject |
| Required skills | Python, R, SQL, Data Analysis, Statistics, GIS, Research, Climate Change | Python, SQL, Artificial Intelligence, Data Analysis, GIS, Disaster Management, Research |
| Nice-to-have skills | Artificial Intelligence, Disaster Management, Data Visualization, Remote Sensing, Leadership, Technical Writing, Power BI | — |
| Screening keywords | policy briefs, publications, journal, climate science, geospatial, knowledge products, research projects, emerging technologies, universities, supervision | — |

- *Check degrees → apply* with this list would mark **13 of 24** applicants not eligible.
- R is found when a CV says "R programming", "R studio" or "Python, R".

### 17. Deputy Manager (NGT)

PPS-08 · 1 vacancy · age 26-33 · 51 applications · post id 54

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 4 | 6 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | GIS, Remote Sensing, Space Science, Computer Science, Artificial Intelligence, Data Science, Information Technology, Engineering, Disaster Management, Environmental Science, Environmental Sciences, Geographic Information, Geographic Inform, Geoinformatics | any subject |
| Required skills | Artificial Intelligence, Data Analysis, GIS, Remote Sensing, Disaster Management, Research, Coordination | Artificial Intelligence, Data Science, Data Analysis, GIS, Disaster Management, Research |
| Nice-to-have skills | Machine Learning, Python, Technical Writing, Digital Transformation, Dashboard, Early Warning, Power BI | — |
| Screening keywords | concept notes, proposals, capacity building, collaboration, universities, drr, presentations, project coordination | — |

- Subjects added beyond the announcement: Geoinformatics.
- *Check degrees → apply* with this list would mark **17 of 51** applicants not eligible.

### 18. Assistant Manager - (NGT)

PPS-07 · 1 vacancy · age 22-28 · 292 applications · post id 55

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Computer Science, Artificial Intelligence, Data Science, Information Technology, GIS, Remote Sensing, Engineering, Disaster Management, Environmental Science, Environmental Sciences, Geographic Information, Geographic Inform, Geoinformatics | any subject |
| Required skills | Data Analysis, GIS, Machine Learning, Database, Data Visualization, Disaster Management, Research | Machine Learning, Artificial Intelligence, Data Analysis, GIS, Disaster Management, Communication, Research |
| Nice-to-have skills | Python, Remote Sensing, Power BI, Excel, SQL, Climate Change, Communication | — |
| Screening keywords | meteorological, geospatial, dashboards, datasets, technical reports, progress reports, workshops, seminars, documentation, drr | — |

- Subjects added beyond the announcement: Geoinformatics.
- *Check degrees → apply* with this list would mark **80 of 292** applicants not eligible.

### 19. Assistant Manager (Procurement)

PPS-07 · 1 vacancy · age 22-28 · 325 applications · post id 56

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Supply Chain Management, Supply Chain, Business Administration, Public Administration, Management Sciences, Management Science, BBA, MBA, MPA, Business Administr, Public Administr, Procurement | any subject |
| Required skills | Procurement, PPRA, Bidding, Tenders, Purchase, Supply Chain, Vendors | ensure, procurement, budget, evaluation, approval, availability |
| Nice-to-have skills | e-PADS, ERP, Excel, Inventory, Auditing, Budget, Contracts | — |
| Screening keywords | rfqs, purchase orders, quotations, specifications, invoices, comparative statement, bid security, procurement plan, stores, tendering | — |

- Subjects added beyond the announcement: Procurement.
- *Check degrees → apply* with this list would mark **234 of 325** applicants not eligible.
- Don't use *tender* (singular) anywhere: it matches "Gender" on every application form. *Tenders* is safe.

### 20. Assistant Manager (Finance/ PPS - 7)

PPS-07 · 1 vacancy · age 22-28 · 199 applications · post id 57

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Accounting, Finance, Commerce, B.Com, M.Com, BCom, MCom, Business Administration, Accountancy, Business Administr | any subject |
| Required skills | Accounting, Budget, Reconciliation, Financial Reporting, Auditing, Excel, Ledger | Accounting, finance |
| Nice-to-have skills | ACCA, ICMA, CMA, AGPR, DDO, SAP, Public Sector | — |
| Screening keywords | cash book, vouchers, expenditure, assignment account, financial statements, payments, liabilities, audit observations, bills, payroll | — |

- *Check degrees → apply* with this list would mark **91 of 199** applicants not eligible.
- Don't use *advances* as a keyword: it matches "advanced" (as in Advanced Excel). The announcement wants Business Administration with a Finance or Accounting major; remove *Business Administration* and *Business Administr* from the subjects to require the major.

### 21. Operator (HVAC & Lift)

PPS-04 · 1 vacancy · age 30-35 · 11 applications · post id 58

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 5 | 5 |
| Education | None | Bachelor |
| Accepted degree subjects | — (leave empty) | any subject |
| Required skills | HVAC, Lift, Elevator, DAE, Maintenance, Chiller | Operate HVAC, Lift Operator |
| Nice-to-have skills | Electrical, Mechanical, Facility Management, Firefighting, Fire Suppression, Air Conditioning | — |
| Screening keywords | ahu, refrigeration, compressor, preventive maintenance, fire alarm, sprinkler, escalator, generator, technician, fire fighting | — |

- Not found in any application: Lift, Elevator, Chiller, Facility Management, Firefighting, Fire Suppression, Air Conditioning, ahu, refrigeration, compressor, fire alarm, sprinkler, escalator, fire fighting.
- Education should be **None**: a DAE is a diploma, and with Bachelor every DAE holder scores 30% on education. **Keep degree subjects empty**: the subject check only looks at Bachelor's degrees and above, so any subject would fail every DAE holder.

### 22. Manager (Operations - NGT)

PPS-09 · 1 vacancy · age 34-45 · 52 applications · post id 59

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 10 | 12 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Computer Science, Information Technology, Artificial Intelligence, Data Science, GIS, Geoinformatics, Remote Sensing, Disaster Management, Geographic Information, Geo Informatics, Geographic Inform, Software Engineering | any subject |
| Required skills | GIS, Remote Sensing, Artificial Intelligence, Machine Learning, Data Analysis, Disaster Management, Early Warning, Leadership | Management |
| Nice-to-have skills | Python, Dashboard, Predictive Analytics, Automation, Weather, Environmental, Project Management | — |
| Screening keywords | situational awareness, decision support, geospatial, satellite imagery, hazards, damage assessment, alerts, disaster response, relief, mapping | — |

- Subjects added beyond the announcement: Software Engineering.
- *Check degrees → apply* with this list would mark **41 of 52** applicants not eligible.
- Not found in any application: disaster response.

### 23. Deputy Manager - Logistics (NGT)

PPS-08 · 1 vacancy · age 26-33 · 88 applications · post id 60

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 4 | 6 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Logistics, Supply Chain, Industrial Engineering, Computer Science, Information Technology, Data Science, GIS, Geoinformatics, Engineering, Business Administration, BBA, MBA, Geographic Information, Geo Informatics, Business Administr, Geographic Inform | any subject |
| Required skills | Logistics, Supply Chain, Inventory, ERP, WMS, Dashboard, Data Analysis, Automation | Management |
| Nice-to-have skills | TMS, UAT, GIS, Power BI, SQL, Fleet, Workflow | — |
| Screening keywords | warehouse, transport, dispatch, replenishment, stock, consignment, tracking, data quality, delivery, reporting | — |

- *Check degrees → apply* with this list would mark **37 of 88** applicants not eligible.
- Not found in any application: TMS.
- The current required skill is only *Management*.

### 24. Assistant Manager Logistics NGT (Smart Warehousing & Inventory)

PPS-07 · 1 vacancy · age 22-28 · 225 applications · post id 61

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Logistics, Supply Chain, Industrial Engineering, Computer Science, Information Technology, Data Science, Engineering, GIS, Geoinformatics, Geographic Information, Geo Informatics, Geographic Inform | any subject |
| Required skills | Warehouse, Inventory, Supply Chain, Logistics, WMS, Dashboard, Data Analysis | Data Science, GIS |
| Nice-to-have skills | Barcode, RFID, IoT, CCTV, AutoCAD, Power BI, Demand Forecasting, ERP | — |
| Screening keywords | fifo, fefo, picking, dispatch, stock, layout, qr code, reconciliation, sensors, relief | — |

- *Check degrees → apply* with this list would mark **104 of 225** applicants not eligible.
- Barcode and RFID appear in one application each, so they are nice-to-have rather than required.

### 25. Assistant Manager (Operations Coordination - GRH)

PPS-07 · 1 vacancy · age 22-28 · 381 applications · post id 62

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Disaster Management, Development Studies, International Relations, IR, Public Administration, MPA, Environmental Sciences, Environmental Science, Geography, Social Sciences, Social Science, Public Administr, Disaster Risk Management, Sociology, Political Science, Economics, Anthropology, Psychology, Social Work, Gender Studies, Peace and Conflict Studies | any subject |
| Required skills | Disaster Management, Coordination, Contingency, Emergency Response, Situation Reports, Report Writing, Information Management | Disaster Management, Testing, information, contingency, plans, briefs, situation |
| Nice-to-have skills | PDMA, DDMA, GIS, Excel, Data Collection, Humanitarian, Stakeholder Engagement | — |
| Screening keywords | briefs, sitrep, response plan, preparedness, early warning, dissemination, data management, information sharing, verification, lessons learned | — |

- Subjects added beyond the announcement: Disaster Risk Management, Sociology, Political Science, Economics, Anthropology, Psychology, Social Work, Gender Studies, Peace and Conflict Studies.
- *Check degrees → apply* with this list would mark **227 of 381** applicants not eligible.
- The current *Testing* came from the previous post's text ("system testing").

### 26. Deputy Manager (Risk Finance - NGT)

PPS-08 · 1 vacancy · age 26-33 · 35 applications · post id 63

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 4 | 6 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Finance, Economics, Financial Engineering, Actuarial Science, Data Science, Computational Finance, Climate Change, Disaster Management | any subject |
| Required skills | Risk Finance, Insurance, Climate Finance, FinTech, Economics, Financial Modeling, Risk Management | Python, R, Artificial Intelligence, Data Analysis, Time Series, Excel, Digital Twin |
| Nice-to-have skills | Parametric, Python, R, Excel, GIS, Green Climate Fund, Proposal, Stakeholder Engagement | — |
| Screening keywords | catastrophe, index-based, contingent, concept note, cost-benefit, blended finance, exposure, reinsurance, world bank, climate | — |

- *Check degrees → apply* with this list would mark **24 of 35** applicants not eligible.
- Not found in any application: Parametric, catastrophe, index-based, concept note, cost-benefit, blended finance.
- Few of the 35 applicants show climate or disaster risk finance; *Risk Management* and *Economics* give the required score something to separate on.

### 27. Assistant Manager (Risk Finance - NGT)

PPS-07 · 1 vacancy · age 22-28 · 194 applications · post id 64

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Finance, Economics, Data Science, Actuarial Science, Environmental Science, Environmental Sciences, Climate Change, Disaster Management | any subject |
| Required skills | Finance, Economics, Data Analysis, Python, R, Excel, Risk Finance | finance, risk, Partner support |
| Nice-to-have skills | GIS, Remote Sensing, Insurance, Climate Finance, Dashboard, Data Visualization, Stata | — |
| Screening keywords | hazards, exposure, loss, data cleaning, parametric, cost-benefit, concept note, climate, econometrics, trigger | — |

- *Check degrees → apply* with this list would mark **114 of 194** applicants not eligible.
- Not found in any application: parametric.

### 28. Deputy Manager - GRH (Coordination & Mobilization)

PPS-08 · 1 vacancy · age 34-45 (as printed) · 97 applications · post id 65

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 4 | 6 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Project Management, Disaster Risk Management, Emergency Management, Business Studies, Business Administration, Public Policy, Development Studies, BBA, MBA, Business Administr, Disaster Management | any subject |
| Required skills | Mobilization, Coordination, Disaster Management, Project Management, Stakeholder Engagement, CSR, Private Sector | Python, R, Data Analysis, Excel, GIS, Disaster Management, Communication |
| Nice-to-have skills | Humanitarian, Data Collection, Preparedness, Partnerships, Donor, Policy Development | — |
| Screening keywords | corporate social responsibility, chamber of commerce, development partners, relief, recovery, in-kind, un agencies, fundraising, logistics, ngos | — |

- Subjects added beyond the announcement: Disaster Management.
- *Check degrees → apply* with this list would mark **58 of 97** applicants not eligible.
- The current skills (Python, R, Excel, GIS…) belong to another post. The announcement prints the age limit for this Deputy Manager post as 34–45 (the other Deputy Manager posts are 26–33); worth checking against the original.

### 29. Deputy Manager - (NGT)

PPS-08 · 1 vacancy · age 26-33 · 87 applications · post id 66

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 4 | 6 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Information Technology, Artificial Intelligence, Computer Science, Data Science, Project Management, Development Studies, Software Engineering | any subject |
| Required skills | Artificial Intelligence, Machine Learning, Dashboard, Portals, Data Management, Project Management, Disaster Management | Disaster Management, Project Management, mobilization, coordination |
| Nice-to-have skills | Python, Power BI, SQL, Predictive, Web Development, Animation, Data Governance | — |
| Screening keywords | registry, csr, decision support, data collection, integration, best practices, platforms, forecasting, lessons learned, interoperability | — |

- Subjects added beyond the announcement: Software Engineering.
- *Check degrees → apply* with this list would mark **56 of 87** applicants not eligible.
- Not found in any application: Data Governance, interoperability.
- The current skills (mobilization, coordination) belong to Deputy Manager – GRH. *Portals* is used instead of *portal*, which also matches "postal".

### 30. Assistant Manager - (NGT Platform & Analytics)

PPS-07 · 1 vacancy · age 22-28 · 24 applications · post id 67

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 6 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Information Technology, Artificial Intelligence, Computer Science, Data Science, Project Management, Development Studies, Software Engineering | any subject |
| Required skills | Data Analysis, Visualization, Dashboard, SQL, Python, Power BI, NLP | Artificial Intelligence, Data Analysis, Disaster Management, Project Management |
| Nice-to-have skills | LLM, Excel, Tableau, Automation, Disaster Management, Early Warning | — |
| Screening keywords | reporting, gap analysis, datasets, analytics, best practices, insights, search | — |

- Subjects added beyond the announcement: Software Engineering.
- *Check degrees → apply* with this list would mark **13 of 24** applicants not eligible.
- Not found in any application: gap analysis.
- The current 6-year minimum and skills came from the Deputy Manager row; the announcement sets no minimum here (experience isn't scored for Assistant Manager posts anyway). *Matrix* (from "gap matrix") is left out: it matches "Matric" on most application forms.

### 31. Deputy Manager (UN)

PPS-08 · 1 vacancy · age 26-33 · 112 applications · post id 68

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 6 | 6 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Development Studies, Disaster Risk Management, Earth Sciences, Earth Science, Disaster Management, Geography, GIS, Remote Sensing, Environmental Sciences, Environmental Science, Geographic Inform | any subject |
| Required skills | GIS, Spatial Analysis, Mapping, Coordination, Disaster Management, Knowledge Management, United Nations | Data Analysis, GIS, development, Coordination |
| Nice-to-have skills | ArcGIS, QGIS, Remote Sensing, Dashboard, E-Learning, Artificial Intelligence, Capacity Building | — |
| Screening keywords | un agencies, undp, unicef, wfp, unhcr, ocha, iom, fao, technical assistance, geospatial, portals, visualization | — |

- Subjects added beyond the announcement: Disaster Management, Geography, GIS, Remote Sensing, Environmental Sciences, Environmental Science, Geographic Inform.
- *Check degrees → apply* with this list would mark **93 of 112** applicants not eligible.
- The announcement asks for BS + 6 years or MS + 4 years. One number can't hold both, so 6 is kept; an MS holder with 4–5 years needs a manual check.

### 32. Assistant Manager (UN)

PPS-07 · 1 vacancy · age 22-28 · 467 applications · post id 69

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Development Studies, Disaster Risk Management, Earth Sciences, Earth Science, Disaster Management, International Relations, IR, Environmental Sciences, Environmental Science | any subject |
| Required skills | Coordination, Database, Data Analysis, Dashboard, Report Writing, Disaster Management, Knowledge Management | Artificial Intelligence, Disaster Management, Coordination, Management |
| Nice-to-have skills | Artificial Intelligence, Power BI, Excel, E-Learning, United Nations, Presentations, GIS | — |
| Screening keywords | un agencies, undp, unicef, wfp, unhcr, ocha, iom, focal person, repository, knowledge products, data collection, validation, briefs | — |

- Subjects added beyond the announcement: Disaster Management, International Relations, IR, Environmental Sciences, Environmental Science.
- *Check degrees → apply* with this list would mark **380 of 467** applicants not eligible.
- Degree subjects are empty at the moment (the post was last saved on 23 Nov). If that was deliberate, keep the field empty.

### 33. Assistant Manager (I/NGOs)

PPS-07 · 1 vacancy · age 22-28 · 494 applications · post id 70

| Setting | Proposed | Now |
|---|---|---|
| Minimum experience (years) | 0 | 0 |
| Education | Bachelor | Bachelor |
| Accepted degree subjects | Development Studies, International Relations, IR, Disaster Risk Management, Social Sciences, Social Science, Public Policy, Disaster Management, Sociology, Political Science, Economics, Anthropology, Psychology, Social Work, Gender Studies, Peace and Conflict Studies | any subject |
| Required skills | Coordination, Information Management, Humanitarian, Database, Disaster Management, NGOs, Monitoring | Artificial Intelligence, Disaster Management, Development, Coordination |
| Nice-to-have skills | Artificial Intelligence, GIS, Excel, Power BI, Data Analysis, KoboToolbox, M&E | — |
| Screening keywords | ingos, beneficiaries, humanitarian assistance, donor, project monitoring, gap analysis, best practices, lessons learned, registration, portals | — |

- Subjects added beyond the announcement: Disaster Management, Sociology, Political Science, Economics, Anthropology, Psychology, Social Work, Gender Studies, Peace and Conflict Studies.
- *Check degrees → apply* with this list would mark **340 of 494** applicants not eligible.
- Degree subjects are empty at the moment (the post was last saved on 19 Nov). If that was deliberate, keep the field empty.
