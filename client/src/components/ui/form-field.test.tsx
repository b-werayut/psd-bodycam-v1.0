import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FormField, FormRequirementNote } from './form-field';
import { SearchSelect } from './search-select';

describe('FormField', () => {
  it('exposes the form-wide requirement guidance once as an accessible note', () => {
    render(
      <FormRequirementNote>
        All fields are required unless marked optional.
      </FormRequirementNote>,
    );

    expect(screen.getByRole('note')).toHaveTextContent(
      'All fields are required unless marked optional.',
    );
  });

  it('links corrective validation to the affected control', () => {
    render(
      <FormField id="employee-code" label="Employee code" error="Enter an employee code">
        <input id="employee-code" />
      </FormField>,
    );

    const input = screen.getByRole('textbox', { name: 'Employee code' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'employee-code-error');
    expect(screen.getByRole('alert')).toHaveAttribute('id', 'employee-code-error');
  });

  it('links persistent help text without marking the control invalid', () => {
    render(
      <FormField id="employee-note" label="Note" hint="Optional">
        <input id="employee-note" />
      </FormField>,
    );

    const input = screen.getByRole('textbox', { name: 'Note' });
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).toHaveAttribute('aria-describedby', 'employee-note-description');
    expect(screen.getByText('Optional')).toHaveAttribute('id', 'employee-note-description');
  });

  it('links an external validation message while keeping the field hint visible', () => {
    render(
      <>
        <FormField id="email" label="Email" hint="Work email" error="Invalid email" errorPlacement="external">
          <input id="email" />
        </FormField>
        <ul><li id="email-error">Invalid email</li></ul>
      </>,
    );
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveAccessibleDescription('Invalid email');
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText('Invalid email')).toHaveLength(1);
    expect(screen.getByText('Work email')).toBeInTheDocument();
  });

  it('marks optional fields in the persistent label without replacing help text', () => {
    render(
      <FormField
        id="employee-phone"
        label="Phone"
        optionalText="Optional"
        hint="Include the country code"
      >
        <input id="employee-phone" />
      </FormField>,
    );

    expect(screen.getByRole('textbox', { name: 'Phone (Optional)' })).toBeInTheDocument();
    expect(screen.getByText('(Optional)')).toHaveClass('font-normal', 'text-muted-foreground');
    expect(screen.getByText('Include the country code')).toBeInTheDocument();
  });

  it('forwards validation semantics through composite controls', () => {
    render(
      <FormField id="linked-user" label="Linked user" error="Choose a user">
        <SearchSelect
          id="linked-user"
          value=""
          onChange={() => undefined}
          options={[]}
          emptyText="No users"
          clearLabel="Clear"
        />
      </FormField>,
    );

    const combobox = screen.getByRole('combobox', { name: 'Linked user' });
    expect(combobox).toHaveAttribute('aria-invalid', 'true');
    expect(combobox).toHaveAttribute('aria-describedby', 'linked-user-error');
  });
});
