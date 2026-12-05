import {
  BRAND_LOGO_PLACEHOLDER_SRC,
  brandLogoDisplaySrc,
  buildBrandLogoSchema,
  countBoundFields,
  isBrandLogoSchema,
  prepareTemplateSchemas,
} from '../fieldBinding';

const LOGO_URL = 'https://cdn.example.com/files/organization-logo/org_1/logo.png';

describe('brand logo elements in the PDF designer', () => {
  it('shows the form logo from the CDN, or the placeholder when there is none', () => {
    expect(brandLogoDisplaySrc('files/organization-logo/org_1/logo.png', 'https://cdn.example.com/')).toBe(LOGO_URL);
    expect(brandLogoDisplaySrc(undefined, 'https://cdn.example.com')).toBe(BRAND_LOGO_PLACEHOLDER_SRC);
    expect(brandLogoDisplaySrc('files/organization-logo/../x.png', 'https://cdn.example.com')).toBe(BRAND_LOGO_PLACEHOLDER_SRC);
    expect(brandLogoDisplaySrc('files/organization-logo/org_1/logo.png', '')).toBe(BRAND_LOGO_PLACEHOLDER_SRC);
  });

  it('builds an image element carrying the brand marker', () => {
    const schema = buildBrandLogoSchema(LOGO_URL);
    expect(schema).toMatchObject({ type: 'image', content: LOGO_URL, dculusBrand: 'logo', objectFit: 'contain' });
    expect(isBrandLogoSchema(schema)).toBe(true);
    expect(isBrandLogoSchema({ ...schema, type: 'text' })).toBe(false);
    expect(isBrandLogoSchema({ type: 'image', content: LOGO_URL })).toBe(false);
  });

  it('re-points brand logos at the current logo on load without touching other elements', () => {
    const plainImage = { name: 'pic', type: 'image', content: 'data:image/png;base64,AAAA' };
    const template = {
      schemas: [[{ ...buildBrandLogoSchema(BRAND_LOGO_PLACEHOLDER_SRC), name: 'brand_logo' }, plainImage]],
    };

    const result = prepareTemplateSchemas(template, [], 'Untitled', LOGO_URL);
    expect(result.changed).toBe(true);
    expect(result.template.schemas[0][0].content).toBe(LOGO_URL);
    expect(result.template.schemas[0][1]).toBe(plainImage);
    expect(result.missingFieldIds).toEqual([]);

    const again = prepareTemplateSchemas(result.template, [], 'Untitled', LOGO_URL);
    expect(again.changed).toBe(false);
    expect(again.template).toBe(result.template);
  });

  it('does not count brand logos as placed form fields', () => {
    expect(countBoundFields([[buildBrandLogoSchema(LOGO_URL)]])).toEqual({});
  });
});
