/**
 * Starter Risk Assessment records. Each record has its own methodology and
 * question set. An administrator can edit the methodology, add questions, or
 * add another assessment later.
 */

export const ASSESSMENT_APPROACH_OPTIONS = ['Qualitative', 'Semi-quantitative', 'Quantitative'] as const;
export const QUESTION_RESPONSE_OPTIONS = ['Yes or No', 'Rating 1 to 5', 'Text', 'Custom Values'] as const;
export const PREVIOUS_QUESTION_RESPONSE_OPTIONS = ['Yes or No', 'Rating 1 to 5', 'Text'] as const;
export const RISK_RESPONSE_CUSTOM_VALUES = 'Mitigate\nTransfer\nAvoid\nAccept';
export const QUESTION_REQUIRED_OPTIONS = ['Yes', 'No'] as const;

export interface RiskAssessmentStarter {
  risk_assessment_id: string;
  risk_assessment_name: string;
  description: string;
  methodology_standard: string;
  assessment_approach: string;
  scoring_method: string;
  likelihood_scale: string;
  impact_scale: string;
  rating_scale: string;
  methodology_notes: string;
}

export interface RiskAssessmentQuestionStarter {
  question_id: string;
  assessmentId: string;
  question_order: string;
  question_category: string;
  question_text: string;
  response_type: string;
  guidance: string;
  required_question: string;
  custom_values?: string;
}

const ratingScale = 'Score = Likelihood x Impact. 1 to 4 Low, 5 to 9 Medium, 10 to 16 High, 17 to 25 Very High. Review any risk with Impact 5 on its own, even when the score is lower.';
const likelihoodScale = '1 Rare, 2 Unlikely, 3 Possible, 4 Likely, 5 Almost certain, over the next 12 months.';
const impactScale = '1 Insignificant, 2 Minor, 3 Moderate, 4 Major, 5 Severe.';

export const PREVIOUS_ASSESSMENT_DESCRIPTIONS: Record<string, string> = {
  'RAS-OPS': 'Methodology for organisation, process, and location entities, including HR.',
  'RAS-IT': 'Methodology for technology entities, including the IT Department.',
  'RAS-VENDOR': 'Methodology for vendor entities.',
  'RAS-BCP': 'Methodology for continuity of critical processes, locations, and applications.',
};

export const ENTITY_STARTER_ASSESSMENTS: readonly RiskAssessmentStarter[] = [
  {
    risk_assessment_id: 'RAS-OPS',
    risk_assessment_name: 'Operational Risk Assessment',
    description: 'Risk and control self-assessment for organisation, process, and location entities, including HR.',
    methodology_standard: 'Basel operational risk event types, COSO inherent and residual risk, and RCSA.',
    assessment_approach: 'Semi-quantitative',
    scoring_method: 'Rate inherent likelihood and impact before controls. Rate control effectiveness from evidence of operation. Rate residual likelihood and impact after those controls. Compare residual risk with appetite.',
    likelihood_scale: likelihoodScale,
    impact_scale: `${impactScale} Consider financial, customer, regulatory, people, and operational impact.`,
    rating_scale: ratingScale,
    methodology_notes: 'Classify each risk under a Basel event type: internal fraud; external fraud; employment practices and workplace safety; clients, products, and business practices; damage to physical assets; business disruption and system failures; execution, delivery, and process management. Inherent risk is the exposure before controls. Residual risk is the exposure after controls as they actually operate.',
  },
  {
    risk_assessment_id: 'RAS-IT',
    risk_assessment_name: 'IT Risk Assessment',
    description: 'Information security risk assessment for technology entities, including the IT Department.',
    methodology_standard: 'NIST SP 800-30 Revision 1 and ISO/IEC 27005.',
    assessment_approach: 'Semi-quantitative',
    scoring_method: 'Identify threat sources, threat events, and vulnerabilities. Rate likelihood and the confidentiality, integrity, and availability impact. Risk is a function of likelihood and impact.',
    likelihood_scale: likelihoodScale,
    impact_scale: `${impactScale} Rate confidentiality, integrity, and availability separately, then use the highest of the three as Impact.`,
    rating_scale: ratingScale,
    methodology_notes: 'Threat sources include hostile cyber or physical attack, human error, structural failure of hardware, software, or environmental controls, and natural or man-made disaster. The analysis is threat-oriented and covers the information and systems this entity depends on.',
  },
  {
    risk_assessment_id: 'RAS-VENDOR',
    risk_assessment_name: 'Vendor Risk Assessment',
    description: 'Third-party risk assessment for vendor entities and services the organisation depends on.',
    methodology_standard: 'Third-party risk due diligence covering service criticality, data access, control evidence, and subcontracting.',
    assessment_approach: 'Semi-quantitative',
    scoring_method: 'Rate inherent vendor risk from criticality, data access, and substitutability. Review control evidence. Rate residual vendor risk after those controls and contract protections.',
    likelihood_scale: likelihoodScale,
    impact_scale: `${impactScale} Consider service disruption, data compromise, regulatory exposure, and customer harm.`,
    rating_scale: ratingScale,
    methodology_notes: 'Assess the vendor before onboarding and again when the service, data, or subcontractors change. Residual risk stays with the organisation even when the activity is outsourced.',
  },
  {
    risk_assessment_id: 'RAS-BCP',
    risk_assessment_name: 'Continuity Assessment',
    description: 'Business continuity assessment for critical processes, locations, and applications.',
    methodology_standard: 'Business impact analysis with recovery time, recovery point, and dependency review.',
    assessment_approach: 'Semi-quantitative',
    scoring_method: 'Identify time-critical activities. Rate impact over 4 hours, 1 day, and 1 week. Set required RTO and RPO. Rate residual continuity risk after recovery arrangements and test evidence.',
    likelihood_scale: likelihoodScale,
    impact_scale: `${impactScale} Consider operational, customer, regulatory, and financial impact of disruption.`,
    rating_scale: ratingScale,
    methodology_notes: 'RTO is the target time to restore the activity. RPO is the maximum acceptable data loss measured in time. A recovery arrangement that has not been tested does not reduce residual risk.',
  },
  {
    risk_assessment_id: 'RAS-FRAUD',
    risk_assessment_name: 'Fraud Risk Assessment',
    description: 'Fraud risk assessment for entities where incentive, opportunity, or override could lead to fraud.',
    methodology_standard: 'Fraud risk assessment using incentive, opportunity, and rationalisation, with preventive and detective controls.',
    assessment_approach: 'Qualitative',
    scoring_method: 'Identify fraud schemes. Assess incentive, opportunity, and rationalisation. Rate residual fraud risk after preventive and detective controls that have evidence of operation.',
    likelihood_scale: likelihoodScale,
    impact_scale: `${impactScale} Consider financial loss, regulatory action, and reputational harm.`,
    rating_scale: ratingScale,
    methodology_notes: 'Cover internal fraud and external fraud. Management override of controls is assessed even when routine controls exist.',
  },
  {
    risk_assessment_id: 'RAS-COMP',
    risk_assessment_name: 'Compliance Risk Assessment',
    description: 'Compliance risk assessment for entities that must meet regulatory or policy obligations.',
    methodology_standard: 'Obligation mapping, control evidence, breach impact, and residual compliance risk.',
    assessment_approach: 'Semi-quantitative',
    scoring_method: 'Identify applicable obligations. Record which obligations are not fully met. Rate likelihood of a breach and the impact of that breach. Rate residual compliance risk after evidenced controls.',
    likelihood_scale: likelihoodScale,
    impact_scale: `${impactScale} Consider fine, sanction, licence restriction, customer redress, and operational restriction.`,
    rating_scale: ratingScale,
    methodology_notes: 'An obligation is met only when current evidence shows the control operates. A policy statement without evidence does not reduce residual risk.',
  },
];

function questions(
  assessmentId: string,
  prefix: string,
  rows: Array<[string, string, string, string, string?]>,
): RiskAssessmentQuestionStarter[] {
  return rows.map((row, index) => ({
    question_id: `${prefix}-${String(index + 1).padStart(2, '0')}`,
    assessmentId,
    question_order: String(index + 1),
    question_category: row[0],
    question_text: row[1],
    response_type: row[2],
    guidance: row[3],
    required_question: 'Yes',
    ...(row[4] ? { custom_values: row[4] } : {}),
  }));
}

export const ENTITY_STARTER_QUESTIONS: readonly RiskAssessmentQuestionStarter[] = [
  ...questions('RAS-OPS', 'Q-OPS', [
    ['Scope', 'Which Basel event types apply to this entity?', 'Text', 'Use one or more of the seven Basel event types. Assess every type that the entity can cause or suffer.'],
    ['Inherent risk', 'What is the inherent likelihood of a reasonably severe operational event in the next 12 months?', 'Rating 1 to 5', 'Rate the event before considering controls. Use the assessment likelihood scale.'],
    ['Inherent risk', 'What is the inherent impact of that event?', 'Rating 1 to 5', 'Use the highest of financial, customer, regulatory, people, and operational impact.'],
    ['Controls', 'Which controls currently reduce this risk, and do they operate as designed?', 'Text', 'Name the control, the owner, and the latest evidence that it operated. Design on paper is not enough.'],
    ['Residual risk', 'What is the residual likelihood after those controls?', 'Rating 1 to 5', 'Rate the likelihood that remains when controls operate as they do today.'],
    ['Residual risk', 'What is the residual impact after those controls?', 'Rating 1 to 5', 'Do not reduce impact only because several controls exist. Use evidence of operating effectiveness.'],
    ['History', 'What losses, incidents, or key risk indicator breaches occurred in the last 12 months?', 'Text', 'Include near misses when they show the control did not operate.'],
    ['Action', 'What further action is required, who owns it, and by when?', 'Text', 'Record the action, owner, and due date. Leave blank only when residual risk is within appetite and no action is needed.'],
  ]),
  ...questions('RAS-IT', 'Q-IT', [
    ['Assets', 'What information and systems does this entity depend on?', 'Text', 'Name the systems, data, and services whose loss would affect this entity.'],
    ['Impact', 'What is the confidentiality, integrity, and availability impact if those systems fail or are compromised?', 'Rating 1 to 5', 'Rate each of confidentiality, integrity, and availability. The assessment Impact is the highest of the three.'],
    ['Threat', 'Which threat sources are relevant to this entity?', 'Text', 'Consider hostile cyber or physical attack, human error, hardware or software failure, environmental control failure, and disaster.'],
    ['Vulnerability', 'Which vulnerabilities could those threat sources exploit?', 'Text', 'Include missing patches, weak access, exposed services, untested recovery, and third-party dependencies.'],
    ['Likelihood', 'How likely is the threat event after existing safeguards?', 'Rating 1 to 5', 'Use the assessment likelihood scale. Consider how often the vulnerability is exposed.'],
    ['Risk', 'What is the resulting IT risk level?', 'Rating 1 to 5', 'Combine likelihood and impact using the assessment rating scale, then record the rating in the guidance notes if the response is a rating.'],
    ['Controls', 'Which safeguards are missing or not operating effectively?', 'Text', 'Name the gap and the evidence. A planned control that is not yet operating is a gap.'],
    ['Action', 'What risk response is recommended?', 'Custom Values', 'State whether to mitigate, transfer, avoid, or accept, and the action owner.', RISK_RESPONSE_CUSTOM_VALUES],
  ]),
  ...questions('RAS-VENDOR', 'Q-VEN', [
    ['Service', 'What service does the vendor provide, and how critical is it to this entity?', 'Text', 'State the service, the business process it supports, and whether a substitute exists.'],
    ['Data', 'What data does the vendor access, store, or process?', 'Text', 'Include personal, confidential, and restricted data, and where the data is held.'],
    ['Inherent risk', 'What is the inherent vendor risk before due diligence?', 'Rating 1 to 5', 'Rate from criticality, data access, and how hard the vendor is to replace.'],
    ['Controls', 'Which security, privacy, and continuity controls has the vendor evidenced?', 'Text', 'Record the evidence and its date. A questionnaire answer without evidence is not a control.'],
    ['Subcontracting', 'Do subcontractors affect the service or the data?', 'Yes or No', 'If yes, name the subcontractor and the activity in the assessment notes.'],
    ['Residual risk', 'What residual vendor risk remains after controls and contract protections?', 'Rating 1 to 5', 'Outsourcing the activity does not transfer accountability for residual risk.'],
    ['Action', 'What contract, monitoring, or exit actions are required?', 'Text', 'Include review frequency, service levels, audit rights, and exit steps.'],
  ]),
  ...questions('RAS-BCP', 'Q-BCP', [
    ['Scope', 'Which activities of this entity are time-critical?', 'Text', 'List the activities that must be restored first.'],
    ['Impact', 'What is the impact if the activity is unavailable for 4 hours, 1 day, and 1 week?', 'Text', 'Rate each period. Use the highest period that breaches appetite as the continuity impact.'],
    ['Recovery', 'What are the required recovery time and recovery point?', 'Text', 'RTO is the target restoration time. RPO is the maximum acceptable data loss measured in time.'],
    ['Dependency', 'Which dependencies or single points of failure affect recovery?', 'Text', 'Include people, sites, systems, vendors, and data flows.'],
    ['Evidence', 'Are backup, failover, and recovery tests in place and current?', 'Yes or No', 'A plan that has not been tested does not reduce residual risk.'],
    ['Residual risk', 'What residual continuity risk remains after the current recovery arrangements?', 'Rating 1 to 5', 'Use test results and known gaps, not the existence of a plan alone.'],
    ['Action', 'What recovery actions are required, and who owns them?', 'Text', 'Include test actions, dependency actions, and the due date.'],
  ]),
  ...questions('RAS-FRAUD', 'Q-FRD', [
    ['Scheme', 'Which fraud schemes could affect this entity?', 'Text', 'Cover internal fraud and external fraud, including payment, procurement, payroll, and data misuse.'],
    ['Incentive', 'What incentive or pressure could lead someone to commit fraud here?', 'Text', 'Consider targets, conflicts of interest, and financial pressure.'],
    ['Opportunity', 'What opportunity exists because of weak segregation, access, or monitoring?', 'Text', 'Name the process step where one person can initiate and conceal the act.'],
    ['Override', 'Can management or a privileged user override the controls?', 'Yes or No', 'If yes, describe the override path and who can use it.'],
    ['Controls', 'Which preventive and detective controls operate, and what evidence shows that?', 'Text', 'Include access review, reconciliation, whistleblowing, and exception monitoring.'],
    ['Residual risk', 'What residual fraud risk remains?', 'Rating 1 to 5', 'Rate after controls that have evidence of operation.'],
    ['Action', 'What investigation or control action is required?', 'Text', 'Record the action, owner, and due date.'],
  ]),
  ...questions('RAS-COMP', 'Q-CMP', [
    ['Obligations', 'Which regulations, licences, and internal policies apply to this entity?', 'Text', 'List the obligations that this entity must meet.'],
    ['Gaps', 'Which obligations are not fully met?', 'Text', 'Name the obligation and the missing evidence or control.'],
    ['Impact', 'What is the impact of a breach?', 'Rating 1 to 5', 'Consider fine, sanction, licence restriction, redress, and operational restriction.'],
    ['Likelihood', 'How likely is a breach given the controls that operate today?', 'Rating 1 to 5', 'Use current evidence, not the existence of a policy.'],
    ['Evidence', 'What evidence shows that each material obligation is met?', 'Text', 'Record the evidence name, owner, and date.'],
    ['Residual risk', 'What residual compliance risk remains?', 'Rating 1 to 5', 'Rate after evidenced controls only.'],
    ['Action', 'What remediation is required, and by when?', 'Text', 'Record the action, owner, and due date.'],
  ]),
];
