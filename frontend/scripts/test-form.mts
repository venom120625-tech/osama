import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ageFrom, emptyForm, formatCnic, formFromParsed, mergeBlank, validateForm } from '../src/lib/applicantForm.ts';
import { parseText } from '../src/lib/parser.ts';
import { NdmaFormSheet } from '../src/components/NdmaFormSheet.tsx';

const fail = (m: string) => { console.log('FAIL:', m); process.exit(1); };
const ok = (c: boolean, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exit(1); };

const parsed = parseText(fs.readFileSync('../samples/cv_ayesha_khan.txt', 'utf8'), 'ayesha.txt');
const pre = formFromParsed(parsed);
ok(pre.name === 'Ayesha Khan' && pre.fatherName === 'Muhammad Khan', 'CV prefill: name and father name');
ok(pre.cnic === '35202-1234567-1' && pre.dob === '1994-03-14', 'CV prefill: CNIC and date of birth (dd/mm -> ISO)');
ok(pre.qualifications[0].board === 'NUST' && pre.qualifications[0].specialization === 'Computer Science', 'CV prefill: qualification row');
ok(pre.experience[0].includes('Senior Data Scientist'), 'CV prefill: experience line -> ' + pre.experience[0]);

const typed = { ...emptyForm(), name: 'Typed Name', contact: '' };
const merged = mergeBlank(typed, pre);
ok(merged.name === 'Typed Name' && merged.fatherName === 'Muhammad Khan', 'prefill never overwrites what the applicant typed');

ok(formatCnic('3520212345671') === '35202-1234567-1' && formatCnic('35202-12') === '35202-12', 'CNIC auto-formatting');
ok(ageFrom('1994-03-14') !== '' && Number(ageFrom('1994-03-14')) >= 30, 'age computed from date of birth: ' + ageFrom('1994-03-14'));

ok(validateForm(emptyForm(), null).length >= 8, 'empty form is rejected (' + validateForm(emptyForm(), null).length + ' problems)');
const complete = { ...pre, contact: '0300 1234567', address: 'House 1, Islamabad', domicile: 'Punjab', signature: 'Ayesha Khan' };
ok(validateForm(complete, 'data:image/jpeg;base64,AAAA').length === 0, 'a complete form with photo passes validation');
ok(validateForm({ ...complete, cnic: '12345' }, 'x').some((e) => e.startsWith('CNIC')), 'bad CNIC is caught');
ok(validateForm(complete, null).includes('Passport-size photograph'), 'missing photo is caught');

// render the sheet in both modes
const photo = 'data:image/jpeg;base64,/9j/AAAA';
const view = renderToStaticMarkup(React.createElement(NdmaFormSheet, { post: 'Assistant Manager IoT Systems', form: complete, photo }));
for (const need of ['Government of Pakistan', 'APPLICATION FORM', 'Assistant Manager IoT Systems', 'Ayesha Khan', 'Muhammad Khan', '35202-1234567-1', '14/03/1994', 'NUST', 'Computer Science', photo, 'Signature of Applicant']) {
  ok(view.includes(need), 'read-only form contains: ' + need.slice(0, 40));
}
ok(!view.includes('<input'), 'read-only form has no input fields (safe to print / export to Word)');
ok(!view.includes('display:flex'), 'no flex layout (Word-compatible)');
const edit = renderToStaticMarkup(React.createElement(NdmaFormSheet, { post: 'X', form: emptyForm(), editable: true }));
ok((edit.match(/<input/g) || []).length === 24, 'editable form has input fields (8 personal + 8 qualification + org + 3 experience + 2 skills + signature + photo): ' + (edit.match(/<input/g) || []).length);
ok(edit.includes('Click to upload') && edit.includes('Passport Size'), 'photo box invites an upload');

// a malicious value must be escaped, not rendered as HTML
const xss = renderToStaticMarkup(React.createElement(NdmaFormSheet, { post: 'X', form: { ...complete, name: '<script>alert(1)</script>' } }));
ok(!xss.includes('<script>') && xss.includes('&lt;script&gt;'), 'HTML in form values is escaped');
console.log('ALL FORM CHECKS PASSED');
void fail;
