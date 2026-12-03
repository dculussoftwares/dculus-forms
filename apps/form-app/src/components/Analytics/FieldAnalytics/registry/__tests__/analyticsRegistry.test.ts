import { FieldType } from '@dculus/types';

// The real hook imports @apollo/client/react, which doesn't load under jest.
jest.mock('../../../../../hooks/useResponseFileUrl', () => ({
  useResponseFileUrl: jest.fn(),
}));

import {
  analyticsRegistry,
  getAnalyticsComponent,
  getAnalyticsDataKey,
  getAnalyticsIcon,
  getSupportedFieldTypes,
  hasAnalyticsSupport,
} from '../analyticsRegistry';
import { TextFieldAnalytics } from '../../TextFieldAnalytics';
import { NumberFieldAnalytics } from '../../NumberFieldAnalytics';
import { RatingFieldAnalytics } from '../../RatingFieldAnalytics';
import { MatrixFieldAnalytics } from '../../MatrixFieldAnalytics';
import { SignatureFieldAnalytics } from '../../SignatureFieldAnalytics';
import { RankingFieldAnalytics } from '../../RankingFieldAnalytics';
import { SelectionFieldAnalytics } from '../../SelectionFieldAnalytics';
import { CheckboxFieldAnalytics } from '../../CheckboxFieldAnalytics';
import { DateFieldAnalytics } from '../../DateFieldAnalytics';
import { EmailFieldAnalytics } from '../../EmailFieldAnalytics';
import { FileUploadFieldAnalytics } from '../../FileUploadFieldAnalytics';
import {
  BarChart3,
  Calendar,
  CheckSquare,
  CircleDot,
  FileText,
  Hash,
  ListOrdered,
  Mail,
  Upload,
  Phone,
  Star,
  EyeOff,
  Link,
  Clock,
  ToggleLeft,
  SlidersHorizontal,
  Images,
  PenTool,
  Table,
  MapPin,
} from 'lucide-react';

describe('analyticsRegistry', () => {
  const registryExpectations = [
    {
      fieldType: FieldType.TEXT_INPUT_FIELD,
      component: TextFieldAnalytics,
      dataKey: 'textAnalytics',
      icon: FileText,
    },
    {
      fieldType: FieldType.TEXT_AREA_FIELD,
      component: TextFieldAnalytics,
      dataKey: 'textAnalytics',
      icon: FileText,
    },
    {
      fieldType: FieldType.NUMBER_FIELD,
      component: NumberFieldAnalytics,
      dataKey: 'numberAnalytics',
      icon: Hash,
    },
    {
      fieldType: FieldType.SELECT_FIELD,
      component: SelectionFieldAnalytics,
      dataKey: 'selectionAnalytics',
      icon: ListOrdered,
    },
    {
      fieldType: FieldType.RADIO_FIELD,
      component: SelectionFieldAnalytics,
      dataKey: 'selectionAnalytics',
      icon: CircleDot,
    },
    {
      fieldType: FieldType.CHECKBOX_FIELD,
      component: CheckboxFieldAnalytics,
      dataKey: 'checkboxAnalytics',
      icon: CheckSquare,
    },
    {
      fieldType: FieldType.DATE_FIELD,
      component: DateFieldAnalytics,
      dataKey: 'dateAnalytics',
      icon: Calendar,
    },
    {
      fieldType: FieldType.EMAIL_FIELD,
      component: EmailFieldAnalytics,
      dataKey: 'emailAnalytics',
      icon: Mail,
    },
    {
      fieldType: FieldType.FILE_UPLOAD_FIELD,
      component: FileUploadFieldAnalytics,
      dataKey: 'fileUploadAnalytics',
      icon: Upload,
    },
    {
      fieldType: FieldType.PHONE_NUMBER_FIELD,
      component: TextFieldAnalytics,
      dataKey: 'textAnalytics',
      icon: Phone,
    },
    {
      fieldType: FieldType.RATING_FIELD,
      component: RatingFieldAnalytics,
      dataKey: 'ratingAnalytics',
      icon: Star,
    },
    {
      fieldType: FieldType.HIDDEN_FIELD,
      component: TextFieldAnalytics,
      dataKey: 'textAnalytics',
      icon: EyeOff,
    },
    {
      fieldType: FieldType.SLIDER_FIELD,
      component: NumberFieldAnalytics,
      dataKey: 'numberAnalytics',
      icon: SlidersHorizontal,
    },
    {
      fieldType: FieldType.IMAGE_CHOICE_FIELD,
      component: CheckboxFieldAnalytics,
      dataKey: 'checkboxAnalytics',
      icon: Images,
    },
    {
      fieldType: FieldType.URL_FIELD,
      component: TextFieldAnalytics,
      dataKey: 'textAnalytics',
      icon: Link,
    },
    {
      fieldType: FieldType.TIME_FIELD,
      component: SelectionFieldAnalytics,
      dataKey: 'selectionAnalytics',
      icon: Clock,
    },
    {
      fieldType: FieldType.YES_NO_FIELD,
      component: SelectionFieldAnalytics,
      dataKey: 'selectionAnalytics',
      icon: ToggleLeft,
    },
    {
      fieldType: FieldType.SIGNATURE_FIELD,
      component: SignatureFieldAnalytics,
      dataKey: 'selectionAnalytics',
      icon: PenTool,
    },
    {
      fieldType: FieldType.MATRIX_FIELD,
      component: MatrixFieldAnalytics,
      dataKey: 'matrixAnalytics',
      icon: Table,
    },
    {
      fieldType: FieldType.ADDRESS_FIELD,
      component: SelectionFieldAnalytics,
      dataKey: 'selectionAnalytics',
      icon: MapPin,
    },
    {
      fieldType: FieldType.RANKING_FIELD,
      component: RankingFieldAnalytics,
      dataKey: 'rankingAnalytics',
      icon: ListOrdered,
    },
  ] as const;

  test('maps each supported field type to the correct metadata', () => {
    registryExpectations.forEach(({ fieldType, component, dataKey, icon }) => {
      expect(hasAnalyticsSupport(fieldType)).toBe(true);
      expect(analyticsRegistry[fieldType]).toMatchObject({
        component,
        dataKey,
        icon,
      });
      expect(getAnalyticsComponent(fieldType)).toBe(component);
      expect(getAnalyticsDataKey(fieldType)).toBe(dataKey);
      expect(getAnalyticsIcon(fieldType)).toBe(icon);
    });
  });

  test('lists all supported field types', () => {
    const expectedTypes = registryExpectations.map(entry => entry.fieldType).sort();
    const actualTypes = getSupportedFieldTypes().sort();

    expect(actualTypes).toEqual(expectedTypes);
  });

  test('falls back gracefully for unsupported field types', () => {
    const unsupportedFieldType = 'unsupported_field_type' as FieldType;

    expect(hasAnalyticsSupport(unsupportedFieldType)).toBe(false);
    expect(getAnalyticsComponent(unsupportedFieldType)).toBeUndefined();
    expect(getAnalyticsDataKey(unsupportedFieldType)).toBeUndefined();
    expect(getAnalyticsIcon(unsupportedFieldType)).toBe(BarChart3);
  });
});
