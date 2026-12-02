import * as assert from 'node:assert/strict';
import { dartType, parseFields, titleField } from '../../src/core/naming/fields';
import {
  camelCase,
  checkName,
  dartName,
  featureNames,
  interfaceName,
  pascalCase,
  singularize,
  snakeCase,
  transliterate,
} from '../../src/core/naming/naming';

describe('Naming Generator', () => {
  it('converts between cases', () => {
    assert.equal(snakeCase('ProductCategory'), 'product_category');
    assert.equal(snakeCase('product-category list'), 'product_category_list');
    assert.equal(snakeCase('HTTPClient'), 'http_client');
    assert.equal(pascalCase('product_category'), 'ProductCategory');
    assert.equal(camelCase('Product Category'), 'productCategory');
  });

  it('turns Turkish input into valid Dart names', () => {
    assert.equal(transliterate('Ürün Çeşitleri ığş İ'), 'Urun Cesitleri igs I');
    assert.equal(snakeCase('Ürün Kategorisi'), 'urun_kategorisi');
    assert.equal(pascalCase('sipariş'), 'Siparis');
    assert.equal(camelCase('Müşteri Adı'), 'musteriAdi');
  });

  it('singularizes in a controlled way', () => {
    const cases: [string, string][] = [
      ['products', 'product'],
      ['categories', 'category'],
      ['boxes', 'box'],
      ['addresses', 'address'],
      ['news', 'news'],
      ['status', 'status'],
      ['people', 'person'],
      ['order_items', 'order_item'],
      ['settings', 'settings'],
      ['auth', 'auth'],
      ['days', 'day'],
    ];
    for (const [plural, singular] of cases) {
      assert.equal(singularize(plural), singular, plural);
    }
  });

  it('derives every feature name centrally', () => {
    const names = featureNames('Products');
    assert.deepEqual(names, {
      feature: 'products',
      entity: 'product',
      pascal: 'Product',
      camel: 'product',
      pluralPascal: 'Products',
      pluralCamel: 'products',
      endpoint: '/products',
      title: 'Products',
    });
    assert.equal(featureNames('auth').pluralPascal, 'AuthList');
    assert.equal(featureNames('order items').endpoint, '/order-items');
  });

  it('builds class and file names together', () => {
    assert.deepEqual(dartName('product', 'cubit'), { className: 'ProductCubit', fileName: 'product_cubit.dart' });
    assert.deepEqual(interfaceName('product', 'service'), {
      className: 'IProductService',
      fileName: 'i_product_service.dart',
    });
  });

  it('rejects invalid names', () => {
    assert.equal(checkName(''), 'empty');
    assert.equal(checkName('  ---  '), 'empty');
    assert.equal(checkName('1products'), 'starts_with_digit');
    assert.equal(checkName('class'), 'reserved');
    assert.equal(checkName('widget'), 'reserved');
    assert.equal(checkName('x'.repeat(61)), 'too_long');
    assert.equal(checkName('../../etc'), undefined, 'path characters are stripped, not passed through');
    assert.equal(snakeCase('../../etc'), 'etc');
  });
});

describe('parseFields', () => {
  it('parses fields with types and nullability', () => {
    const { fields, errors } = parseFields('id: int, name: String, price: double?, tags: List<String>, created_at: DateTime');
    assert.deepEqual(errors, []);
    assert.deepEqual(
      fields.map((f) => [f.name, f.jsonKey, dartType(f), f.kind]),
      [
        ['id', 'id', 'int', 'int'],
        ['name', 'name', 'String', 'String'],
        ['price', 'price', 'double?', 'double'],
        ['tags', 'tags', 'List<String>', 'list'],
        ['createdAt', 'created_at', 'DateTime', 'DateTime'],
      ],
    );
  });

  it('supports newlines, maps and nested models', () => {
    const { fields } = parseFields('meta: Map<String,dynamic>\nowner: UserModel?\nitems: List<OrderItemModel>');
    assert.deepEqual(
      fields.map((f) => [f.kind, f.inner]),
      [
        ['map', undefined],
        ['model', 'UserModel'],
        ['list', 'OrderItemModel'],
      ],
    );
  });

  it('reports problems per entry', () => {
    const { errors } = parseFields('id int, class: String, a: Foo<Bar>, b: int, b: String');
    assert.deepEqual(
      errors.map((e) => e.problem),
      ['syntax', 'name', 'type', 'duplicate'],
    );
  });

  it('allows callbacks and widgets only for widgets', () => {
    assert.equal(parseFields('onTap: VoidCallback').errors.length, 0, 'treated as a model type name');
    assert.equal(parseFields('onTap: VoidCallback?', { allowWidgetTypes: true }).fields[0]?.kind, 'callback');
    assert.equal(parseFields('child: Widget', { allowWidgetTypes: true }).fields[0]?.kind, 'widget');
  });

  it('finds a title field', () => {
    assert.equal(titleField(parseFields('id: String, title: String').fields)?.name, 'title');
    assert.equal(titleField(parseFields('id: int').fields), undefined);
  });
});
