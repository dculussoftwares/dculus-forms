import React, { useState } from 'react';
import { Button, Input } from '@dculus/ui';
import { Plus, X } from 'lucide-react';
import { MAX_CHOICE_OPTIONS } from '@dculus/types';
import { ErrorMessage } from './ErrorMessage';
import { useFieldSettingsConstants } from './useFieldSettingsConstants';
import { OptionsSettingsProps } from './types';

/**
 * Settings component for option-based fields (Select, Radio, Checkbox)
 * Handles adding, editing, and removing options
 */
export const OptionsSettings: React.FC<OptionsSettingsProps> = ({
  options,
  isConnected,
  isReadOnly = false,
  errors,
  addOption,
  updateOption,
  removeOption,
  insertOptions,
}) => {
  const constants = useFieldSettingsConstants();
  const isEditable = isConnected && !isReadOnly;
  // A fresh empty row stays quiet until the user has left it; schema errors still show at once
  const [touched, setTouched] = useState<ReadonlySet<number>>(new Set());
  const atLimit = options.length >= MAX_CHOICE_OPTIONS;

  const handlePaste = (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!insertOptions || !/\r?\n/.test(text)) return;
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    e.preventDefault();
    insertOptions(index, lines);
  };

  return (
    <div className={constants.CSS_CLASSES.SECTION_SPACING}>
      <div className="flex items-center justify-between">
        <h4 className={constants.CSS_CLASSES.SECTION_TITLE}>
          {constants.SECTION_TITLES.OPTIONS}
        </h4>
        <Button
          size="sm"
          variant="ghost"
          onClick={addOption}
          disabled={!isEditable || atLimit}
          className="h-8 px-2"
          type="button"
        >
          <Plus className="w-4 h-4 mr-1" />
          {constants.BUTTONS.ADD}
        </Button>
      </div>
      
      <div data-field-path="options" className={constants.CSS_CLASSES.INPUT_SPACING}>
        {options.map((option: string, index: number) => {
          const isEmpty = !option || option.trim() === '';
          const hasError = errors.options && Array.isArray(errors.options) && errors.options[index];
          const showEmpty = isEmpty && (touched.has(index) || Boolean(hasError));
          
          return (
            <div
              key={index}
              data-settings-field
              data-field-path={`options.${index}`}
              className="space-y-1"
            >
              <div className="flex items-center space-x-2">
                <Input
                  value={option}
                  onChange={(e) => updateOption(index, e.target.value)}
                  onPaste={(e) => handlePaste(index, e)}
                  onBlur={() => setTouched((prev) => new Set(prev).add(index))}
                  placeholder={constants.PLACEHOLDERS.OPTION_PLACEHOLDER(index)}
                  disabled={!isEditable}
                  className={`${constants.CSS_CLASSES.TEXT_SMALL} flex-1 ${
                    showEmpty ? constants.CSS_CLASSES.EMPTY_OPTION : ''
                  }`}
                />
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => {
                    setTouched(new Set());
                    removeOption(index);
                  }}
                  disabled={!isEditable}
                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                  type="button"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
              <ErrorMessage
                error={hasError || (showEmpty ? constants.ERROR_MESSAGES.OPTION_EMPTY : undefined)}
              />
            </div>
          );
        })}
      </div>
      <ErrorMessage
        error={atLimit ? constants.ERROR_MESSAGES.TOO_MANY_OPTIONS : errors.options?.message}
      />
    </div>
  );
};