/** Every tool in the Integration Studio catalogue. Which of them can be connected is decided by the backend. */

export const EVERY_INDUSTRY = 'Used in every industry';

interface Industry {
  name: string;
  /** What the tools are for, and their names separated by commas. */
  groups: Array<[purpose: string, tools: string]>;
}

const INDUSTRIES: Industry[] = [
  {
    name: 'Used in every industry',
    groups: [
      ['IT service desk and support', 'ServiceNow, Jira Service Management, Zendesk, Freshservice, Freshdesk, ManageEngine ServiceDesk Plus, BMC Helix ITSM, Ivanti Neurons for ITSM, HaloITSM, TOPdesk, SolarWinds Service Desk, SysAid, EasyVista, Zoho Desk, Help Scout, Front, Intercom, Kayako, HappyFox, LiveAgent, osTicket, Zammad, GLPI'],
      ['Projects and teamwork', 'Jira, Asana, monday.com, ClickUp, Trello, Linear, Smartsheet, Wrike, Basecamp, Notion, Airtable, Coda, Microsoft Planner, Microsoft Project, Zoho Projects, Teamwork, Todoist, Azure DevOps, Adobe Workfront, Planview, Miro, Mural, Lucidchart'],
      ['Chat and meetings', 'Slack, Microsoft Teams, Google Chat, Google Meet, Zoom, Webex, GoTo Meeting, Mattermost, Rocket.Chat, Discord, Telegram, WhatsApp Business, LINE Official Account, RingCentral, Dialpad, 8x8, Zoho Cliq'],
      ['SMS, calls and contact centre', 'Twilio, Vonage, Plivo, Sinch, Infobip, Bird, MSG91, Gupshup, Exotel, Knowlarity, Ozonetel, Route Mobile, Genesys Cloud, NICE CXone, Five9, Talkdesk, Amazon Connect, Aircall, Avaya'],
      ['Email and calendar', 'Microsoft Outlook, Gmail, Google Calendar, Zoho Mail, Amazon SES, SendGrid, Mailgun, Postmark, Brevo, Calendly, Cal.com, Acuity Scheduling'],
      ['Sign-in and access', 'Microsoft Entra ID, Active Directory, Okta, Auth0, Ping Identity, OneLogin, JumpCloud, CyberArk, SailPoint, Saviynt, BeyondTrust, Delinea, Cisco Duo, Keycloak, Google Workspace Directory, HashiCorp Vault, 1Password, LastPass, Bitwarden, miniOrange, RSA SecurID'],
      ['Devices and IT assets', 'Microsoft Intune, Microsoft Configuration Manager, Jamf Pro, Kandji (Iru), Omnissa Workspace ONE, ManageEngine Endpoint Central, Lansweeper, Snipe-IT, Flexera One, Device42, NinjaOne, Tanium, Atera, ConnectWise Automate, Datto RMM, N-able N-central, Kaseya VSA, Automox, Hexnode, SOTI MobiControl, Scalefusion, Asset Panda, EZOfficeInventory, Armis'],
      ['Cloud and servers', 'Amazon Web Services, Microsoft Azure, Google Cloud, Oracle Cloud Infrastructure, IBM Cloud, Alibaba Cloud, DigitalOcean, Akamai, Vultr, Hetzner Cloud, OVHcloud, VMware vSphere, Nutanix, Proxmox VE, Microsoft Hyper-V, Red Hat OpenShift, Kubernetes, Docker, Cloudflare, Fastly, Citrix, E2E Networks'],
      ['Cyber threat protection', 'CrowdStrike Falcon, Microsoft Defender, Microsoft Sentinel, SentinelOne, Palo Alto Cortex XDR, Splunk Enterprise Security, IBM QRadar, Elastic Security, Google Security Operations, Sophos, Trend Micro Vision One, Fortinet FortiGate, Cisco Secure Endpoint, Zscaler, Netskope, Proofpoint, Mimecast, Abnormal AI, Barracuda, Bitdefender GravityZone, ESET Protect, Check Point, Trellix, Darktrace, Vectra AI, Exabeam, Securonix, Sumo Logic, Rapid7 InsightIDR, Arctic Wolf, Huntress, Seqrite'],
      ['Security weaknesses and code checks', 'Tenable, Qualys VMDR, Rapid7 InsightVM, Wiz, Snyk, Prisma Cloud, Orca Security, Checkmarx, Veracode, SonarQube, HackerOne, Bugcrowd, Burp Suite, Invicti, Aqua Security, Sysdig, Mend.io, Black Duck, GitGuardian, Semgrep, Intruder, Detectify'],
      ['Monitoring and on-call', 'Datadog, New Relic, Dynatrace, Grafana, Prometheus, PagerDuty, Sentry, Zabbix, Nagios, PRTG, SolarWinds Observability, ThousandEyes, AppDynamics, LogicMonitor, Site24x7, Pingdom, UptimeRobot, Better Stack, Honeycomb, Checkmk, Icinga, incident.io, xMatters, Statuspage'],
      ['Risk, audit and compliance', 'OneTrust, Vanta, Drata, Archer, MetricStream, AuditBoard, Secureframe, Sprinto, Scrut Automation, Hyperproof, LogicGate, Diligent, NAVEX, SAI360, Resolver, Riskonnect, Workiva, BitSight, SecurityScorecard, UpGuard, ProcessUnity, TrustArc, Securiti, BigID'],
      ['HR and payroll', 'Workday, SAP SuccessFactors, Oracle Fusion HCM, ADP Workforce Now, BambooHR, UKG Pro, Dayforce, Rippling, Deel, Remote, Zoho People, Keka, greytHR, Darwinbox, HiBob, Personio, Gusto, Paychex Flex, Paycom, Paylocity, Paycor, Factorial, Employment Hero, HROne, Zimyo, PeopleStrong, Lattice, Culture Amp, 15Five'],
      ['Hiring and background checks', 'Greenhouse, Lever, SmartRecruiters, Ashby, Workable, iCIMS, Jobvite, Teamtailor, Zoho Recruit, Bullhorn, LinkedIn Talent Solutions, Indeed, Naukri, foundit, Checkr, HireRight, AuthBridge, HackerRank'],
      ['Staff training', 'Cornerstone, Docebo, LinkedIn Learning, Udemy Business, Coursera for Business, KnowBe4, TalentLMS, Absorb LMS, 360Learning, Litmos, Pluralsight, Skillsoft, Go1, Degreed'],
      ['Customers and sales', 'Salesforce, HubSpot, Zoho CRM, Dynamics 365 Sales, Pipedrive, LeadSquared, Freshsales, Close, Copper, Insightly, SugarCRM, Creatio, Keap, Bitrix24, Kylas, Outreach, Salesloft, Gong, Apollo.io, ZoomInfo, Lusha, Cognism'],
      ['ERP', 'SAP S/4HANA, SAP Business One, SAP ECC, Oracle Fusion Cloud ERP, Oracle E-Business Suite, Oracle NetSuite, JD Edwards EnterpriseOne, Dynamics 365 Finance, Dynamics 365 Business Central, Odoo, ERPNext, Acumatica, Epicor Kinetic, Infor CloudSuite, IFS Cloud, Sage X3, Unit4, Ramco ERP, SYSPRO, QAD'],
      ['Purchasing and suppliers', 'SAP Ariba, Coupa, Jaggaer, Ivalua, GEP SMART, Zycus, Procurify, Precoro, Tradeshift, Basware, Tipalti, Kissflow, Zip'],
      ['Accounting, tax and expenses', 'TallyPrime, QuickBooks Online, Xero, Zoho Books, Sage Intacct, FreshBooks, Wave, MYOB, Busy Accounting, Marg ERP, Vyapar, SAP Concur, Expensify, Ramp, Brex, Zoho Expense, Spendesk, Pleo, BILL, ClearTax, Avalara, Vertex, BlackLine, FloQast, Anaplan, Navan'],
      ['Payments and billing', 'Stripe, Razorpay, PayPal, Adyen, Square, PayU, Cashfree Payments, PhonePe, Paytm, CCAvenue, BillDesk, Easebuzz, Instamojo, Juspay, Pine Labs, Checkout.com, Worldpay, Braintree, Authorize.net, Mollie, GoCardless, Klarna, Mercado Pago, Paystack, Flutterwave, Wise, Payoneer, Chargebee, Recurly, Zuora, Paddle'],
      ['Documents, signatures and contracts', 'SharePoint, OneDrive, Google Drive, Box, Dropbox, Egnyte, Confluence, Nextcloud, M-Files, OpenText Content Management, Laserfiche, DocuWare, Hyland OnBase, Docusign, Adobe Acrobat Sign, Zoho Sign, PandaDoc, SignNow, DigiLocker, Leegality, Digio, eMudhra, Ironclad, Icertis, Agiloft, LinkSquares, SpotDraft, Juro, ABBYY'],
      ['Data, databases and reports', 'Google Sheets, Microsoft Excel, Snowflake, Databricks, Google BigQuery, Amazon Redshift, Microsoft Fabric, Power BI, Tableau, Looker, Qlik Sense, Metabase, Apache Superset, ThoughtSpot, Domo, Sisense, Zoho Analytics, PostgreSQL, MySQL, MariaDB, Microsoft SQL Server, Oracle Database, MongoDB, Redis, Elasticsearch, Apache Cassandra, Amazon DynamoDB, Supabase, Firebase, ClickHouse, Teradata, IBM Db2, SAP HANA, Confluent, Apache Kafka, Fivetran, Airbyte, dbt, Informatica, Collibra, Alation, Alteryx'],
      ['Automation and software development', 'Zapier, Make, n8n, Workato, MuleSoft, Boomi, SnapLogic, Celigo, Tray.ai, Power Automate, Zoho Flow, UiPath, Automation Anywhere, SS&C Blue Prism, Pabbly Connect, GitHub, GitLab, Bitbucket, Jenkins, CircleCI, Terraform, Ansible, Puppet, Argo CD, Postman, JFrog Artifactory, LaunchDarkly, Vercel, Netlify, TeamCity, BrowserStack, TestRail, Apigee, Kong'],
      ['AI services', 'OpenAI, Anthropic Claude, Google Gemini, Microsoft Copilot, Amazon Bedrock, Mistral AI, Cohere, Hugging Face, Perplexity, ElevenLabs, Pinecone, DeepL, Glean, Sarvam AI'],
      ['Marketing, surveys and design', 'Meta Ads, Google Ads, LinkedIn Ads, Microsoft Advertising, TikTok Ads, Google Analytics, Google Search Console, Adobe Analytics, Mixpanel, Amplitude, Segment, Hotjar, Mailchimp, Klaviyo, Adobe Marketo Engage, ActiveCampaign, Constant Contact, Braze, Iterable, MoEngage, CleverTap, WebEngage, Hootsuite, Buffer, Sprout Social, Semrush, Ahrefs, Canva, Figma, SurveyMonkey, Typeform, Google Forms, Jotform, Qualtrics, Medallia, Trustpilot'],
      ['Offices and buildings', 'Envoy, Robin, OfficeSpace, Eptura, IBM TRIRIGA, Planon, ServiceChannel, Facilio, Kisi, Brivo, Verkada, Honeywell Forge, Johnson Controls OpenBlue, Siemens Desigo CC, ZKTeco'],
    ],
  },
  {
    name: 'Banking and lending',
    groups: [
      ['Core banking and loans', 'Temenos, Finacle, Oracle FLEXCUBE, Mambu, Thought Machine, TCS BaNCS, FIS, Fiserv, Jack Henry, Backbase, nCino, FinnOne Neo, Newgen, Lentra, Perfios'],
      ['Credit scores', 'TransUnion CIBIL, Experian, Equifax, CRIF High Mark, FICO, Dun & Bradstreet'],
      ['Identity checks and fraud', 'NICE Actimize, ComplyAdvantage, Onfido, Jumio, Sumsub, Signzy, IDfy, HyperVerge, LexisNexis Risk Solutions, LSEG World-Check, Feedzai'],
      ['Bank account data', 'Plaid, Yodlee, Tink, TrueLayer, Setu, Finvu'],
    ],
  },
  {
    name: 'Investments and wealth',
    groups: [
      ['Market data', 'Bloomberg, FactSet, Morningstar, S&P Capital IQ, PitchBook'],
      ['Portfolios and trading', 'BlackRock Aladdin, SimCorp, Charles River IMS, Addepar, Orion Advisor Solutions, Envestnet, Zerodha Kite Connect, Upstox, Interactive Brokers, Alpaca, Coinbase, Fireblocks'],
      ['Investor records', 'Carta, CAMS, KFintech'],
    ],
  },
  {
    name: 'Insurance',
    groups: [
      ['Policies and agencies', 'Guidewire, Duck Creek, Sapiens, Majesco, Applied Epic, Vertafore AMS360, EZLynx, Socotra, Insurity, BriteCore'],
      ['Claims and risk', 'Verisk, Shift Technology, CCC Intelligent Solutions, Snapsheet, Tractable'],
    ],
  },
  {
    name: 'Healthcare',
    groups: [
      ['Patient records', 'Epic, Oracle Health (Cerner), athenahealth, eClinicalWorks, NextGen Healthcare, MEDITECH, Veradigm, DrChrono, AdvancedMD, Tebra, Elation Health, OpenEMR, OpenMRS, Practo, HealthPlix, Eka Care, ABDM (ABHA)'],
      ['Health data exchange', 'Redox, Health Gorilla, InterSystems HealthShare, Rhapsody, Particle Health'],
      ['Scans and labs', 'Philips IntelliSpace PACS, GE HealthCare Centricity, Sectra PACS, Orthanc, Labcorp, Quest Diagnostics'],
      ['Hospital operations and billing', 'RLDatix, symplr, QGenda, TigerConnect, Zocdoc, Phreesia, Availity, Waystar, Doxy.me'],
    ],
  },
  {
    name: 'Pharma and life sciences',
    groups: [
      ['Quality and safety', 'Veeva Vault, MasterControl, TrackWise Digital, ETQ Reliance, Qualio, Greenlight Guru, Oracle Argus Safety, ArisGlobal, TraceLink'],
      ['Labs and trials', 'LabWare, LabVantage, STARLIMS, SampleManager LIMS, Benchling, Dotmatics, Medidata Rave, IQVIA, REDCap, Castor EDC'],
    ],
  },
  {
    name: 'Dental, vet, fitness and beauty',
    groups: [
      ['Dental and vet clinics', 'Dentrix, Eaglesoft, Open Dental, Curve Dental, ezyVet, IDEXX Cornerstone, Covetrus Pulse'],
      ['Fitness and salons', 'Mindbody, Vagaro, Fresha, Glofox, Zenoti, Strava, Fitbit, Garmin Connect'],
    ],
  },
  {
    name: 'Manufacturing',
    groups: [
      ['Factory and machine data', 'SAP Digital Manufacturing, Siemens Opcenter, Siemens Insights Hub, Rockwell FactoryTalk, Plex, Tulip, DELMIA Apriso, AVEVA PI System, Ignition, Kepware, PTC ThingWorx, MachineMetrics, Cognex, Katana, MRPeasy, Fishbowl'],
      ['Product design', 'Siemens Teamcenter, PTC Windchill, Dassault ENOVIA, SOLIDWORKS PDM, Autodesk Fusion, AutoCAD, Arena PLM'],
      ['Maintenance and quality', 'IBM Maximo, Fiix, UpKeep, Limble, MaintainX, eMaint, HxGN EAM, Minitab, InfinityQS'],
    ],
  },
  {
    name: 'Fashion and textiles',
    groups: [
      ['Design and production', 'Centric PLM, Gerber AccuMark, Lectra, BlueCherry, WFX, ApparelMagic, Datatex, CLO 3D'],
    ],
  },
  {
    name: 'Automotive',
    groups: [
      ['Dealers and listings', 'CDK Global, Reynolds and Reynolds, Tekion, Dealertrack, VinSolutions, DealerSocket, Autotrader, Cars.com, CarDekho, CarWale'],
      ['Workshops and connected cars', 'Shopmonkey, Tekmetric, Mitchell 1, Smartcar, Tesla Fleet API'],
    ],
  },
  {
    name: 'Aviation and defence',
    groups: [
      ['Maintenance and flights', 'Ramco Aviation, AMOS (Swiss-AS), TRAX, CAMP Systems, Veryon, IFS Maintenix, FlightAware, Cirium, ForeFlight, Leon Software, Deltek Costpoint'],
    ],
  },
  {
    name: 'Retail and online stores',
    groups: [
      ['Online stores', 'Shopify, WooCommerce, Adobe Commerce (Magento), BigCommerce, Wix, Squarespace, PrestaShop, OpenCart, Salesforce Commerce Cloud, SAP Commerce Cloud, commercetools, VTEX, Dukaan'],
      ['Marketplaces', 'Amazon Seller Central, Flipkart Seller Hub, Meesho, Myntra, Walmart Marketplace, eBay, Etsy, Shopee, Lazada, Noon, ONDC'],
      ['Shop billing and stores', 'Lightspeed, Clover, LS Central, GoFrugal, Ginesys, Logic ERP, NCR Voyix, Oracle Retail'],
      ['Orders and customer experience', 'Unicommerce, Vinculum, EasyEcom, Linnworks, Cin7, Loop Returns, Gorgias, Yotpo, Algolia, Akeneo'],
    ],
  },
  {
    name: 'Consumer goods and distribution',
    groups: [
      ['Field sales and market data', 'Bizom, FieldAssist, BeatRoute, Ivy Mobility, NielsenIQ, Circana, Repsly, Trax Retail'],
    ],
  },
  {
    name: 'Real estate',
    groups: [
      ['Property listings', '99acres, MagicBricks, Housing.com, NoBroker, Square Yards, Zillow, Realtor.com, Rightmove, Zoopla, Property Finder, Bayut, CoStar'],
      ['Property and lead management', 'Yardi, MRI Software, AppFolio, Buildium, Entrata, RealPage, Sell.do, Follow Up Boss, VTS, Matterport, MyGate, ADDA'],
    ],
  },
  {
    name: 'Construction and engineering',
    groups: [
      ['Projects and sites', 'Procore, Autodesk Construction Cloud, Oracle Primavera P6, Oracle Aconex, Buildertrend, Fieldwire, Trimble Viewpoint, PlanRadar, Raken, CMiC, Powerplay, Buildxact, DroneDeploy, OpenSpace'],
      ['Design and drawings', 'Autodesk Revit, Navisworks, Tekla Structures, Bluebeam, Bentley ProjectWise'],
    ],
  },
  {
    name: 'Education',
    groups: [
      ['Learning and exams', 'Canvas LMS, Moodle, Blackboard, D2L Brightspace, Google Classroom, Schoology, Turnitin, Proctorio, ExamSoft, Kahoot!, Quizlet, Khan Academy, Kaltura, Panopto, Teachable, Thinkific, Classplus'],
      ['Admissions and student records', 'PowerSchool, Ellucian Banner, Ellucian Colleague, PeopleSoft Campus Solutions, Workday Student, Infinite Campus, Skyward, Clever, ClassLink, Slate, Fedena, Teachmint, MasterSoft, Camu, Meritto'],
    ],
  },
  {
    name: 'Government',
    groups: [
      ['India', 'Aadhaar e-KYC, UMANG, GeM, NIC eOffice, GST Network, MCA21, CPPP eProcurement, PFMS, API Setu'],
      ['Other countries', 'Tyler Technologies, Accela, OpenGov, Granicus, CivicPlus, Esri ArcGIS, SAM.gov, Grants.gov, Login.gov, GOV.UK Notify, GOV.UK Pay, Singpass, UAE PASS, NEOGOV'],
    ],
  },
  {
    name: 'Police, fire and public safety',
    groups: [
      ['Emergency response and video', 'Axon Evidence, Motorola CommandCentral, Mark43, CentralSquare, RapidSOS, Everbridge, Genetec Security Center, Milestone XProtect, ImageTrend, ESO, First Due, AlertMedia'],
    ],
  },
  {
    name: 'Telecom and networks',
    groups: [
      ['Telecom operations and billing', 'Amdocs, Netcracker, Ericsson Network Manager, Nokia NetAct, Oracle Communications, CSG, Comarch, Hansen Technologies, Blue Planet, Splynx'],
      ['Network equipment', 'Cisco Catalyst Center, Cisco Meraki, Juniper Mist, HPE Aruba Central, Ubiquiti UniFi, NetBox, Infoblox, NETSCOUT'],
    ],
  },
  {
    name: 'Energy and utilities',
    groups: [
      ['Power grids and meters', 'Schneider EcoStruxure, GE Vernova GridOS, Oracle Utilities, SAP for Utilities, Itron, Landis+Gyr, ABB Ability, Siemens Spectrum Power, UtilityAPI, Arcadia'],
      ['Solar and vehicle charging', 'Enphase, SolarEdge, SMA Sunny Portal, Sungrow iSolarCloud, Huawei FusionSolar, Aurora Solar, OpenSolar, ChargePoint'],
    ],
  },
  {
    name: 'Oil, gas and mining',
    groups: [
      ['Oil and gas', 'SLB Delfi, Halliburton Landmark, Quorum Software, Peloton WellView, Aspen HYSYS, W Energy, Enverus'],
      ['Mining', 'Micromine, Deswik, Datamine, Maptek Vulcan, GEOVIA Surpac, Seequent Leapfrog, Modular Mining, Wenco'],
    ],
  },
  {
    name: 'Workplace safety and sustainability',
    groups: [
      ['Health and safety', 'Enablon, Intelex, Cority, VelocityEHS, Sphera, SafetyCulture, EcoOnline, Benchmark Gensuite, Evotix'],
      ['Carbon and ESG reporting', 'Persefoni, Watershed, Sweep, EcoVadis, IBM Envizi, Updapt'],
    ],
  },
  {
    name: 'Logistics and shipping',
    groups: [
      ['Couriers and carriers', 'FedEx, UPS, DHL, USPS, Delhivery, Blue Dart, DTDC, XpressBees, Shadowfax, India Post, Aramex, Maersk, Porter, Lalamove'],
      ['Shipping and tracking', 'Shiprocket, ShipStation, Shippo, EasyPost, AfterShip, ClickPost, NimbusPost, Sendcloud, ShipBob, project44, FourKites'],
      ['Transport, warehouse and customs', 'Oracle Transportation Management, SAP Transportation Management, Blue Yonder, Manhattan Active, Descartes, CargoWise, e2open, Flexport, Freightos, Locus, FarEye, Magaya, ICEGATE'],
    ],
  },
  {
    name: 'Ports and marine',
    groups: [
      ['Ships and terminals', 'MarineTraffic, Veson IMOS, Navis N4, BASSnet, ShipNet, Spire Maritime'],
    ],
  },
  {
    name: 'Fleet, transport and maps',
    groups: [
      ['Vehicles and drivers', 'Samsara, Geotab, Motive, Verizon Connect, Teletrac Navman, Webfleet, Fleetio, Fleetx, LocoNav, WheelsEye, Uber for Business'],
      ['Routes and maps', 'Onfleet, Route4Me, OptimoRoute, Bringg, Google Maps Platform, Mapbox, HERE Technologies, TomTom, MapmyIndia Mappls'],
    ],
  },
  {
    name: 'Hotels and rentals',
    groups: [
      ['Hotel management', 'Oracle OPERA Cloud, Mews, Cloudbeds, apaleo, Stayntouch, RMS Cloud, eZee Absolute, Hotelogix, SiteMinder, RateGain, IDeaS, Duetto, Canary Technologies'],
      ['Rentals and booking sites', 'Guesty, Hostaway, Lodgify, Booking.com, Expedia, Airbnb, Agoda, MakeMyTrip, Goibibo, Tripadvisor'],
    ],
  },
  {
    name: 'Travel and tours',
    groups: [
      ['Flights, buses and trains', 'Amadeus, Sabre, Travelport, Duffel, Navitaire, Kiwi.com, Skyscanner, TBO.com, IRCTC, redBus'],
      ['Tours and business travel', 'Viator, GetYourGuide, Rezdy, FareHarbor, Bokun, TravelPerk, Egencia, Yatra'],
    ],
  },
  {
    name: 'Restaurants and food delivery',
    groups: [
      ['Restaurant operations', 'Toast, Petpooja, TouchBistro, Oracle Simphony, Restroworks, PAR Brink POS, Restaurant365, MarketMan, 7shifts, OpenTable, Resy, SevenRooms'],
      ['Orders and delivery', 'Zomato, Swiggy, Uber Eats, DoorDash, Grubhub, Deliveroo, Just Eat, Olo, Deliverect, UrbanPiper, DotPe'],
    ],
  },
  {
    name: 'Legal',
    groups: [
      ['Case and document management', 'Clio, MyCase, PracticePanther, Smokeball, Filevine, LEAP, iManage, NetDocuments, Intapp, Aderant, Elite 3E, Provakil, Legistify'],
      ['Research and evidence', 'Relativity, Everlaw, DISCO, Westlaw, Lexis+, Harvey, Luminance, Manupatra, SCC Online, eCourts India'],
    ],
  },
  {
    name: 'Accounting and consulting firms',
    groups: [
      ['Projects and time', 'Kantata, Certinia, Deltek Vantagepoint, BigTime, Harvest, Toggl Track, Clockify, Accelo, Scoro'],
      ['Tax and audit practice', 'Karbon, TaxDome, Canopy, CCH Axcess, UltraTax CS, Intuit Lacerte, Drake Tax, Caseware, Winman, CompuTax'],
    ],
  },
  {
    name: 'Media and publishing',
    groups: [
      ['Websites and content', 'WordPress, Drupal, Adobe Experience Manager, Contentful, Sanity, Strapi, Webflow, Arc XP, Chartbeat, Google Ad Manager, Substack'],
      ['Video, audio and images', 'YouTube, Vimeo, Brightcove, Mux, JW Player, Frame.io, Adobe Creative Cloud, Avid MediaCentral, Dalet, Bynder, Cloudinary, Getty Images, Shutterstock, Spotify, Twitch'],
    ],
  },
  {
    name: 'Gaming, sports and events',
    groups: [
      ['Games and mobile apps', 'Unity, Unreal Engine, Steam, PlayFab, Roblox, Xsolla, AppsFlyer, Adjust, Branch, GameAnalytics'],
      ['Events and sports', 'Ticketmaster, BookMyShow, SeatGeek, Eventbrite, Cvent, Bizzabo, Whova, vFairs, TeamSnap, Hudl, Catapult'],
    ],
  },
  {
    name: 'Agriculture',
    groups: [
      ['Farms and crops', 'John Deere Operations Center, Climate FieldView, Cropin, AGRIVI, Farmers Edge, Conservis, Bushel, AgriWebb, CropX, DeHaat, Ninjacart, eNAM, Farmbrite'],
      ['Weather', 'DTN, Tomorrow.io, OpenWeather'],
    ],
  },
  {
    name: 'Food production',
    groups: [
      ['Food safety and tracing', 'TraceGains, FoodLogiQ, Safefood 360, iFoodDS, SafetyChain, Aptean Food and Beverage ERP, FSSAI FoSCoS'],
    ],
  },
  {
    name: 'Charities and religious groups',
    groups: [
      ['Donors and fundraising', 'Raiser\'s Edge NXT, Bloomerang, DonorPerfect, Neon CRM, CiviCRM, Donorbox, Givebutter, GoFundMe, GiveIndia, Ketto, Milaap'],
      ['Grants, volunteers and congregations', 'Benevity, Submittable, Fluxx, Foundant, VolunteerHub, Planning Center, Pushpay, Tithely'],
    ],
  },
  {
    name: 'Home and field services',
    groups: [
      ['Jobs and technicians', 'ServiceTitan, Housecall Pro, Jobber, FieldEdge, Dynamics 365 Field Service, Salesforce Field Service, Zuper, ServiceMax, Workiz, Simpro, Praxedo, Urban Company, Angi, Thumbtack'],
    ],
  },
  {
    name: 'Smart devices and sensors',
    groups: [
      ['Connected devices', 'AWS IoT Core, Azure IoT Hub, Particle, Losant, Samsung SmartThings, Tuya, Home Assistant, Philips Hue, Monnit, The Things Network'],
    ],
  },
];

/** Tools with a file in `public/integration-logos`, named after `slug`. To add a logo, add its file and list it here. */
const LOGOS = new Set((
  '1password abb-ability activecampaign adp-workforce-now adyen aftership airbnb airbyte aircall airtable akamai algolia ' +
  'alibaba-cloud amplitude ansible anthropic-claude apache-cassandra apache-kafka apache-superset apigee appdynamics aqua-security ' +
  'argo-cd asana auth0 autocad autodesk-construction-cloud autodesk-fusion autodesk-revit basecamp better-stack bigcommerce bitbucket ' +
  'bitdefender-gravityzone bitwarden booking-com bookmyshow box braintree branch braze brevo brex browserstack buffer bugcrowd ' +
  'burp-suite cal-com calendly chargebee checkmarx checkmk circleci cisco-catalyst-center cisco-duo cisco-meraki ' +
  'cisco-secure-endpoint citrix civicrm clickhouse clickup clockify close cloudflare cloudinary coda cohere coinbase confluence ' +
  'contentful coursera-for-business databricks datadog datto-rmm dbt deepl deliveroo dhl digitalocean discord docker doordash dropbox ' +
  'drupal dynatrace ebay egnyte elastic-security elasticsearch elevenlabs ericsson-network-manager erpnext esri-arcgis etsy ' +
  'eventbrite expedia expensify fareharbor fastly fedex figma firebase fitbit flightaware fortinet-fortigate gameanalytics ' +
  'garmin-connect getyourguide github gitlab gmail gofundme google-ad-manager google-ads google-analytics google-bigquery ' +
  'google-calendar google-chat google-classroom google-cloud google-drive google-forms google-gemini google-maps-platform google-meet ' +
  'google-search-console google-security-operations google-sheets google-workspace-directory goto-meeting grafana greenhouse gusto ' +
  'hackerone hackerrank hashicorp-vault help-scout here-technologies hetzner-cloud hibob home-assistant hootsuite hotjar ' +
  'huawei-fusionsolar hubspot hugging-face icinga indeed intercom intuit-lacerte jenkins jfrog-artifactory jira ' +
  'jira-service-management john-deere-operations-center just-eat kahoot keycloak khan-academy klarna kong kubernetes lastpass ' +
  'launchdarkly line-official-account linear looker losant mailchimp mailgun make mapbox mariadb mattermost mercado-pago meta-ads ' +
  'metabase miro mistral-ai mixpanel mongodb moodle mural myob mysql n8n netlify new-relic nextcloud nokia-netact notion nutanix odoo ' +
  'okta openai opencart opentext-content-management paddle pagerduty paychex-flex payoneer paypal paytm perplexity personio ' +
  'philips-hue phonepe pinecone pingdom pipedrive pluralsight postgresql postman prestashop prometheus proxmox-ve puppet qlik-sense ' +
  'qualtrics qualys-vmdr quickbooks-online quizlet razorpay red-hat-openshift redis roblox rocket-chat sage-intacct sage-x3 ' +
  'samsung-smartthings sanity sap-ariba sap-business-one sap-commerce-cloud sap-concur sap-digital-manufacturing sap-ecc ' +
  'sap-for-utilities sap-hana sap-s-4hana sap-successfactors sap-transportation-management seatgeek securityscorecard segment semrush ' +
  'sendgrid sentry shopee shopify siemens-desigo-cc siemens-insights-hub siemens-opcenter siemens-spectrum-power siemens-teamcenter ' +
  'snowflake snyk sonarqube splunk-enterprise-security spotify square squarespace statuspage steam strapi strava stripe substack ' +
  'sumo-logic supabase surveymonkey swiggy sysdig teamcity teamwork telegram teradata terraform tesla-fleet-api testrail thumbtack ' +
  'ticketmaster tiktok-ads todoist toggl-track tomtom trello trend-micro-vision-one trimble-viewpoint tripadvisor trustpilot twilio ' +
  'twitch typeform uber-eats uber-for-business ubiquiti-unifi udemy-business uipath unity unreal-engine ups usps vercel ' +
  'verizon-connect vfairs vimeo vmware-vsphere vonage vtex vultr webex webflow whatsapp-business wise wix woocommerce wordpress xero ' +
  'youtube zabbix zapier zendesk zerodha-kite-connect zillow zoho-analytics zoho-books zoho-cliq zoho-crm zoho-desk zoho-expense ' +
  'zoho-flow zoho-mail zoho-people zoho-projects zoho-recruit zoho-sign zomato zoom'
).split(' '));

export interface CatalogueTool {
  name: string;
  slug: string;
  purpose: string;
  industry: string;
}

function slugOf(name: string): string {
  return name.toLowerCase().replace(/&/g, 'and').replace(/\+/g, 'plus').normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export const CATALOGUE_TOOLS: CatalogueTool[] = INDUSTRIES.flatMap(({ name: industry, groups }) =>
  groups.flatMap(([purpose, tools]) => tools.split(', ').map((name) => ({ name, slug: slugOf(name), purpose, industry }))),
);

export const CATALOGUE_INDUSTRIES = INDUSTRIES.map(({ name, groups }) => ({ name, purposes: groups.map(([purpose]) => purpose) }));

/** The address of a tool's logo, or null when we do not have one we may use. */
export function logoOf(name: string): string | null {
  const slug = slugOf(name);
  return LOGOS.has(slug) ? `/integration-logos/${slug}.svg` : null;
}
