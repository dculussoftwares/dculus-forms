import React from 'react';
import {
  Type,
  CheckSquare,
  Calendar,
  List,
  Hash,
  AtSign,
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
  ListOrdered,
} from 'lucide-react';
import { FieldType } from '@dculus/types';

export const getFieldIcon = (fieldType: FieldType): React.ReactNode => {
  switch (fieldType) {
    case FieldType.TEXT_INPUT_FIELD:
    case FieldType.TEXT_AREA_FIELD:
      return <Type className="h-4 w-4" />;

    case FieldType.EMAIL_FIELD:
      return <AtSign className="h-4 w-4" />;

    case FieldType.PHONE_NUMBER_FIELD:
      return <Phone className="h-4 w-4" />;

    case FieldType.URL_FIELD:
      return <Link className="h-4 w-4" />;

    case FieldType.TIME_FIELD:
      return <Clock className="h-4 w-4" />;

    case FieldType.YES_NO_FIELD:
      return <ToggleLeft className="h-4 w-4" />;

    case FieldType.SLIDER_FIELD:
      return <SlidersHorizontal className="h-4 w-4" />;

    case FieldType.IMAGE_CHOICE_FIELD:
      return <Images className="h-4 w-4" />;

    case FieldType.SIGNATURE_FIELD:
      return <PenTool className="h-4 w-4" />;

    case FieldType.MATRIX_FIELD:
      return <Table className="h-4 w-4" />;

    case FieldType.ADDRESS_FIELD:
      return <MapPin className="h-4 w-4" />;

    case FieldType.RANKING_FIELD:
      return <ListOrdered className="h-4 w-4" />;

    case FieldType.RATING_FIELD:
      return <Star className="h-4 w-4" />;

    case FieldType.HIDDEN_FIELD:
      return <EyeOff className="h-4 w-4" />;

    case FieldType.NUMBER_FIELD:
      return <Hash className="h-4 w-4" />;

    case FieldType.CHECKBOX_FIELD:
      return <CheckSquare className="h-4 w-4" />;

    case FieldType.DATE_FIELD:
      return <Calendar className="h-4 w-4" />;

    case FieldType.SELECT_FIELD:
    case FieldType.RADIO_FIELD:
      return <List className="h-4 w-4" />;

    case FieldType.FILE_UPLOAD_FIELD:
      return <Upload className="h-4 w-4" />;

    default:
      return <Type className="h-4 w-4" />;
  }
};
