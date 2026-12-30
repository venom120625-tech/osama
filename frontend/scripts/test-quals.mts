// Academic qualifications: every started row needs degree, specialization, board / university and a valid passing year.
import assert from 'node:assert/strict';
import { emptyForm, fieldErrors, qualificationGaps, qualificationProblem, validateForm } from '../src/lib/applicantForm.ts';

const q = (over = {}) => ({ degree: 'BS', specialization: 'Commerce', board: 'AIOU', year: '2025', ...over });
assert.deepEqual(qualificationGaps(q()), []);
assert.deepEqual(qualificationGaps({ degree: '', specialization: '', board: '', year: '' }), [], 'an empty row is ignored');
assert.deepEqual(qualificationGaps(q({ year: '' })), ['year']);
assert.equal(qualificationProblem(q({ year: '' })), 'add the passing year');
assert.equal(qualificationProblem(q({ year: '1890' })), `the passing year must be between 1950 and ${new Date().getFullYear() + 1}`);
assert.equal(qualificationProblem(q({ specialization: '', board: ' ' })), 'add the specialization and board / university');
assert.deepEqual(qualificationGaps({ degree: '', specialization: '', board: '', year: '2019' }), ['degree', 'specialization', 'board']);

const form = { ...emptyForm(), qualifications: [q({ year: '' }), { degree: '', specialization: '', board: '', year: '' }] };
assert.equal(fieldErrors(form, 'photo').qualifications, 'Qualification 1: add the passing year');
assert.ok(validateForm(form, 'photo').includes('Academic qualification 1: add the passing year'));
assert.equal(fieldErrors({ ...form, qualifications: [q()] }, 'photo').qualifications, undefined);
console.log('qualification checks passed');
