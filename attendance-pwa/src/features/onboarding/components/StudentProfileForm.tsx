import { useState, type FormEvent } from 'react';

import { Button, Card, Icon } from '@/components';
import { ACADEMIC_YEAR_OPTIONS, SEMESTER_OPTIONS } from '@/constants';
import type { StudentProfile, StudentProfileInput } from '@/types';
import {
  cn,
  validateStudentProfileInput,
  type ProfileFieldErrors,
  type ProfileFieldName,
} from '@/utils';

interface StudentProfileFormProps {
  mode: 'create' | 'edit';
  initialValues?: StudentProfile | null;
  isSubmitting: boolean;
  submitError?: string | null;
  onSubmit: (input: StudentProfileInput) => Promise<void>;
  onCancel?: () => void;
}

function buildInitialFormState(initialValues?: StudentProfile | null): StudentProfileInput {
  return {
    studentName: initialValues?.studentName ?? '',
    collegeName: initialValues?.collegeName ?? '',
    department: initialValues?.department ?? '',
    semester: initialValues?.semester ?? '',
    division: initialValues?.division ?? '',
    batch: initialValues?.batch ?? '',
    academicYear: initialValues?.academicYear ?? '2026-27',
    defaultTargetPercentage: initialValues?.defaultTargetPercentage,
  };
}

export function StudentProfileForm({
  mode,
  initialValues,
  isSubmitting,
  submitError,
  onSubmit,
  onCancel,
}: StudentProfileFormProps) {
  const [formValues, setFormValues] = useState<StudentProfileInput>(() =>
    buildInitialFormState(initialValues),
  );
  const [touched, setTouched] = useState<Partial<Record<ProfileFieldName, boolean>>>({});
  const [submittedOnce, setSubmittedOnce] = useState(false);

  const validation = validateStudentProfileInput(formValues);

  const getFieldError = (field: ProfileFieldName): string | undefined => {
    if (!submittedOnce && !touched[field]) {
      return undefined;
    }
    return validation.errors[field];
  };

  const handleFieldChange = (field: ProfileFieldName, value: string) => {
    setFormValues((prev) => ({ ...prev, [field]: value }));
  };

  const handleFieldBlur = (field: ProfileFieldName) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmittedOnce(true);

    if (!validation.isValid) {
      return;
    }

    await onSubmit(formValues);
  };

  const inputBaseClass = (hasError: boolean) =>
    cn('aos-input mt-1.5', hasError && 'border-red-500 focus:border-red-500 focus:shadow-none');

  const renderError = (field: ProfileFieldName, errors: ProfileFieldErrors) => {
    const message = getFieldError(field) ?? (submittedOnce ? errors[field] : undefined);
    if (!message) {
      return null;
    }
    return (
      <p
        id={`${field}-error`}
        role="alert"
        className="mt-1 text-xs font-medium text-red-600 dark:text-red-400"
      >
        {message}
      </p>
    );
  };

  return (
    <Card className="p-5">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {submitError ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-200"
          >
            <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <span>{submitError}</span>
          </div>
        ) : null}

        {/* Student Name (Optional) */}
        <div>
          <label
            htmlFor="studentName"
            className="flex items-center justify-between text-xs font-bold text-aos-navy"
          >
            <span>Student Name</span>
            <span className="font-medium text-aos-muted">Optional</span>
          </label>
          <input
            id="studentName"
            name="studentName"
            type="text"
            autoComplete="name"
            value={formValues.studentName ?? ''}
            onChange={(e) => handleFieldChange('studentName', e.target.value)}
            onBlur={() => handleFieldBlur('studentName')}
            placeholder="e.g., Aarav Mehta"
            aria-invalid={Boolean(getFieldError('studentName'))}
            aria-describedby={getFieldError('studentName') ? 'studentName-error' : undefined}
            className={inputBaseClass(Boolean(getFieldError('studentName')))}
          />
          {renderError('studentName', validation.errors)}
        </div>

        {/* College Name */}
        <div>
          <label htmlFor="collegeName" className="block text-xs font-bold text-aos-navy">
            College Name <span className="text-red-500">*</span>
          </label>
          <input
            id="collegeName"
            name="collegeName"
            type="text"
            required
            value={formValues.collegeName}
            onChange={(e) => handleFieldChange('collegeName', e.target.value)}
            onBlur={() => handleFieldBlur('collegeName')}
            placeholder="e.g., National Institute of Technology"
            aria-invalid={Boolean(getFieldError('collegeName'))}
            aria-describedby={getFieldError('collegeName') ? 'collegeName-error' : undefined}
            className={inputBaseClass(Boolean(getFieldError('collegeName')))}
          />
          {renderError('collegeName', validation.errors)}
        </div>

        {/* Branch / Department */}
        <div>
          <label htmlFor="department" className="block text-xs font-bold text-aos-navy">
            Branch / Department <span className="text-red-500">*</span>
          </label>
          <input
            id="department"
            name="department"
            type="text"
            required
            value={formValues.department}
            onChange={(e) => handleFieldChange('department', e.target.value)}
            onBlur={() => handleFieldBlur('department')}
            placeholder="e.g., Computer Science & Engineering"
            aria-invalid={Boolean(getFieldError('department'))}
            aria-describedby={getFieldError('department') ? 'department-error' : undefined}
            className={inputBaseClass(Boolean(getFieldError('department')))}
          />
          {renderError('department', validation.errors)}
        </div>

        {/* Semester */}
        <div>
          <label htmlFor="semester" className="block text-xs font-bold text-aos-navy">
            Semester <span className="text-red-500">*</span>
          </label>
          <select
            id="semester"
            name="semester"
            required
            value={formValues.semester}
            onChange={(e) => handleFieldChange('semester', e.target.value)}
            onBlur={() => handleFieldBlur('semester')}
            aria-invalid={Boolean(getFieldError('semester'))}
            aria-describedby={getFieldError('semester') ? 'semester-error' : undefined}
            className={inputBaseClass(Boolean(getFieldError('semester')))}
          >
            <option value="">Select semester</option>
            {SEMESTER_OPTIONS.map((sem) => (
              <option key={sem} value={sem}>
                {sem}
              </option>
            ))}
          </select>
          {renderError('semester', validation.errors)}
        </div>

        {/* Division & Batch */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="division" className="block text-xs font-bold text-aos-navy">
              Division <span className="text-red-500">*</span>
            </label>
            <input
              id="division"
              name="division"
              type="text"
              required
              value={formValues.division}
              onChange={(e) => handleFieldChange('division', e.target.value)}
              onBlur={() => handleFieldBlur('division')}
              placeholder="e.g., A"
              aria-invalid={Boolean(getFieldError('division'))}
              aria-describedby={getFieldError('division') ? 'division-error' : undefined}
              className={inputBaseClass(Boolean(getFieldError('division')))}
            />
            {renderError('division', validation.errors)}
          </div>

          <div>
            <label htmlFor="batch" className="block text-xs font-bold text-aos-navy">
              Batch <span className="text-red-500">*</span>
            </label>
            <input
              id="batch"
              name="batch"
              type="text"
              required
              value={formValues.batch}
              onChange={(e) => handleFieldChange('batch', e.target.value)}
              onBlur={() => handleFieldBlur('batch')}
              placeholder="e.g., B1"
              aria-invalid={Boolean(getFieldError('batch'))}
              aria-describedby={getFieldError('batch') ? 'batch-error' : undefined}
              className={inputBaseClass(Boolean(getFieldError('batch')))}
            />
            {renderError('batch', validation.errors)}
          </div>
        </div>

        {/* Academic Year */}
        <div>
          <label htmlFor="academicYear" className="block text-xs font-bold text-aos-navy">
            Academic Year <span className="text-red-500">*</span>
          </label>
          <input
            id="academicYear"
            name="academicYear"
            type="text"
            required
            value={formValues.academicYear}
            onChange={(e) => handleFieldChange('academicYear', e.target.value)}
            onBlur={() => handleFieldBlur('academicYear')}
            placeholder="e.g., 2026-27"
            aria-invalid={Boolean(getFieldError('academicYear'))}
            aria-describedby={getFieldError('academicYear') ? 'academicYear-error' : undefined}
            className={inputBaseClass(Boolean(getFieldError('academicYear')))}
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {ACADEMIC_YEAR_OPTIONS.map((year) => (
              <button
                key={year}
                type="button"
                onClick={() => handleFieldChange('academicYear', year)}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-bold transition-colors',
                  formValues.academicYear === year
                    ? 'bg-aos-yellow text-[#102442] dark:text-[#000000]'
                    : 'border border-aos-border bg-aos-bg text-aos-muted hover:border-aos-yellow hover:text-aos-navy',
                )}
              >
                {year}
              </button>
            ))}
          </div>
          {renderError('academicYear', validation.errors)}
        </div>

        <div className="flex items-center gap-2.5 pt-2">
          {onCancel ? (
            <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
              Cancel
            </Button>
          ) : null}
          <Button type="submit" fullWidth size="lg" disabled={isSubmitting}>
            {isSubmitting
              ? 'Saving...'
              : mode === 'create'
                ? 'Complete Onboarding'
                : 'Save Changes'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
