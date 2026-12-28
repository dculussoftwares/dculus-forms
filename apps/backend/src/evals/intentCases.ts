import type { IntentTier } from '../lib/intentClassifier.js';

/**
 * Labelled user messages for the chat intent router. `expected` is the cheapest tier that can
 * still do the job: 'question' turns get NO tools, so anything that edits the form must not
 * land there.
 */
export const INTENT_CASES: ReadonlyArray<{ message: string; expected: IntentTier }> = [
  // simple — single edits
  { message: 'add an email field', expected: 'simple' },
  { message: 'Add a phone number question', expected: 'simple' },
  { message: 'add a dropdown for country with India, USA, UK', expected: 'simple' },
  { message: 'rename "Full name" to "Your name"', expected: 'simple' },
  { message: 'make the email field required', expected: 'simple' },
  { message: 'delete the age question', expected: 'simple' },
  { message: 'move the phone field above email', expected: 'simple' },
  { message: 'add a new page called Payment', expected: 'simple' },
  { message: 'change the submit button to "Register now"', expected: 'simple' },
  { message: 'change the placeholder of name to "Jane Doe"', expected: 'simple' },
  { message: 'add a quiz question about the capital of France', expected: 'simple' },
  { message: 'yes', expected: 'simple' },
  { message: 'undo that', expected: 'simple' },
  { message: 'Can you add a date of birth field?', expected: 'simple' },
  { message: 'How do I make the phone field optional? Just do it for me', expected: 'simple' },
  // complex — analysis, bulk, multi-step, integrations
  { message: 'review my form and suggest improvements', expected: 'complex' },
  { message: 'merge page 2 and page 3', expected: 'complex' },
  { message: 'make all fields required', expected: 'complex' },
  { message: 'remix this into a customer feedback survey', expected: 'complex' },
  { message: 'send me an email when someone submits', expected: 'complex' },
  { message: 'add a webhook to https://example.com/hook', expected: 'complex' },
  { message: 'email me when someone answers yes', expected: 'complex' },
  // complex — automations (proposeAutomation is full-tier only)
  { message: 'send responses to Google Sheets', expected: 'complex' },
  { message: 'pause the newsletter automation', expected: 'complex' },
  { message: 'email me when someone answers yes to the newsletter question', expected: 'complex' },
  { message: 'every Monday send me a summary of new responses', expected: 'complex' },
  { message: 'send a weekly digest to team@example.com', expected: 'complex' },
  { message: 'send them a follow-up email 3 days later', expected: 'complex' },
  { message: 'create an automation that notifies sales when budget is over 5000', expected: 'complex' },
  { message: 'suggest validation rules for my fields', expected: 'complex' },
  { message: "what's missing from this form?", expected: 'complex' },
  { message: 'reorganize the form into logical sections', expected: 'complex' },
  { message: 'convert this into a quiz', expected: 'complex' },
  // complex — needs a full-tier tool (conditions, type change, cross-page relocation)
  { message: 'show the phone field only if contact method is Phone', expected: 'complex' },
  { message: 'hide page 3 when the answer to "Attending?" is No', expected: 'complex' },
  { message: 'add a condition so the address field shows only for delivery', expected: 'complex' },
  { message: 'skip to the last page if they choose No', expected: 'complex' },
  { message: 'change the age field to a dropdown', expected: 'complex' },
  { message: 'convert the country field into radio buttons', expected: 'complex' },
  { message: 'copy the email field to page 2', expected: 'complex' },
  { message: 'move the phone field to the Contact page', expected: 'complex' },
  { message: 'move the email field to page 2', expected: 'complex' },
  { message: 'copy this field to the last page', expected: 'complex' },
  // complex — existing logic: list, explain, fix, disable (listConditionRules/proposeConditionChange)
  { message: 'fix my broken logic', expected: 'complex' },
  { message: "why doesn't my rule work?", expected: 'complex' },
  { message: 'Why is the Phone field never showing?', expected: 'complex' },
  { message: 'my conditions are not working', expected: 'complex' },
  { message: 'turn off the rule for the phone field', expected: 'complex' },
  { message: 'delete the condition that hides page 2', expected: 'complex' },
  { message: 'disable all my logic rules', expected: 'complex' },
  { message: 'list my rules', expected: 'complex' },
  { message: 'what conditions does this form have?', expected: 'complex' },
  { message: 'check my logic for problems', expected: 'complex' },
  // complex — translation touches every field (updateFieldsBatch is in core and full; full has
  // the step budget for page titles and the intro as well). Must never be 'question' (no tools).
  { message: 'translate the form to Tamil', expected: 'complex' },
  { message: 'Translate all field labels into English', expected: 'complex' },
  { message: 'can you translate this form to tamil?', expected: 'complex' },
  // complex — non-Latin (Tamil) messages: the English patterns can't read them
  { message: 'மின்னஞ்சல் புலத்தைச் சேர்க்கவும்', expected: 'complex' }, // "add an email field"
  { message: 'படிவத்தை ஆங்கிலத்திற்கு மொழிபெயர்க்கவும்', expected: 'complex' }, // "translate the form to English"
  { message: 'தொலைபேசி புலத்தை கட்டாயமாக்கு', expected: 'complex' }, // "make the phone field required"
  // mixed script with a clear English single edit stays simple
  { message: 'add a text field called பெயர்', expected: 'simple' },
  // simple — rich text blocks (addRichText / updateRichText are core-tier tools)
  { message: 'add a heading "About you" above the name field', expected: 'simple' },
  { message: 'add a paragraph explaining the refund policy', expected: 'simple' },
  { message: 'insert a text block with instructions at the top', expected: 'simple' },
  { message: 'rewrite the welcome paragraph to sound friendlier', expected: 'simple' },
  // complex — grid layouts (createGrid / placeFieldsInGrid / removeFromGrid are full-tier)
  { message: 'put first name and last name side by side', expected: 'complex' },
  { message: 'show email and phone in two columns', expected: 'complex' },
  { message: 'add a 3-column grid with city, state and zip', expected: 'complex' },
  { message: 'ungroup the address grid', expected: 'complex' },
  { message: 'place the date and time fields next to each other', expected: 'complex' },
  // complex — brand kits and form settings (their tools are full-tier only)
  { message: 'use our brand kit', expected: 'complex' },
  { message: 'apply the Acme brand kit to this form', expected: 'complex' },
  { message: 'switch to the company brand', expected: 'complex' },
  { message: 'close the form after 100 responses', expected: 'complex' },
  { message: 'stop accepting submissions on 31 December', expected: 'complex' },
  { message: 'set a response limit of 50', expected: 'complex' },
  { message: 'change the thank you message', expected: 'complex' },
  { message: 'update the thank-you screen to mention the 2 day reply time', expected: 'complex' },
  { message: 'require sign in to respond', expected: 'complex' },
  { message: 'turn on bot protection', expected: 'complex' },
  { message: 'set the quiz pass mark to 70%', expected: 'complex' },
  { message: 'how do I change the thank you message?', expected: 'question' },
  // question — no edits expected
  { message: 'how do I translate my form?', expected: 'question' },
  { message: 'what field types do you support?', expected: 'question' },
  { message: 'How do conditions work?', expected: 'question' },
  { message: 'how do I add conditional logic?', expected: 'question' },
  { message: 'How do I show a field only when another is Yes?', expected: 'question' },
  { message: 'Can you explain what a hint is?', expected: 'question' },
  { message: 'do you support file uploads?', expected: 'question' },
  { message: "what's the difference between radio and checkbox?", expected: 'question' },
  { message: 'what are the available options for validation?', expected: 'question' },
  { message: 'how do I put two fields side by side?', expected: 'question' },
];
