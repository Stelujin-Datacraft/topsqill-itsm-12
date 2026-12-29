/** More tools with a public API: stores, shipping, schools, and other industries. */
import {
  address, apiKey, base64, basic, bearer, choice, client, clientToken, email, google, googleKey, googleSteps, googleUser, header, hidden,
  inAddress, keyAsUser, last, link, list, login, nextHeader, none, offset, page, part, server, site, text, token, tool,
} from '../define';
import { geotabFetch } from '../geotab';
import type { ToolAuth, ToolList } from '../tools';

const rows = (label: string, path: string, items: string, paging: ToolList['paging'], sample: string, more: Partial<ToolList> = {}) => list(label, path, items, paging, sample, more);
const key = (name: string, docs: string, how: string, base: string, auth: ToolAuth, lists: ToolList[], more: Record<string, unknown> = {}) => tool(name, { how, docs, fields: [apiKey()], base, auth, lists, ...more });

export const MORE = [
  tool('Shopify', {
    how: 'In Shopify admin, open Settings, Apps and sales channels, Develop apps, create an app and install it. Copy the Admin API access token.',
    docs: 'https://shopify.dev/docs/api/admin-rest', fields: [site('.myshopify.com', 'Store name'), apiKey('Admin API access token')],
    base: (v) => `https://${v.site}.myshopify.com`, auth: header('X-Shopify-Access-Token'),
    lists: [
      rows('Products', '/admin/api/2025-01/products.json?limit={size}', 'products', link('link'), 'id,title,vendor,product_type,status,created_at,updated_at'),
      rows('Orders', '/admin/api/2025-01/orders.json?status=any&limit={size}', 'orders', link('link'), 'id,name,email,financial_status,fulfillment_status,total_price,currency,created_at'),
      rows('Customers', '/admin/api/2025-01/customers.json?limit={size}', 'customers', link('link'), 'id,first_name,last_name,email,phone,orders_count,created_at'),
    ],
  }),
  tool('WooCommerce', {
    how: 'In WordPress, open WooCommerce, Settings, Advanced, REST API, and add a key with Read permission. Copy the consumer key and secret.',
    docs: 'https://woocommerce.github.io/woocommerce-rest-api-docs/', fields: [address('https://shop.example.com'), text('consumerKey', 'Consumer key'), hidden('consumerSecret', 'Consumer secret')],
    base: server, auth: basic('consumerKey', 'consumerSecret'),
    lists: [
      rows('Products', '/wp-json/wc/v3/products?per_page={size}&page=1', '', page(), 'id,name,sku,status,price,stock_quantity,date_created'),
      rows('Orders', '/wp-json/wc/v3/orders?per_page={size}&page=1', '', page(), 'id,number,status,total,currency,billing.email,date_created'),
      rows('Customers', '/wp-json/wc/v3/customers?per_page={size}&page=1', '', page(), 'id,email,first_name,last_name,username,date_created'),
    ],
  }),
  tool('Adobe Commerce (Magento)', {
    how: 'In Magento admin, open System, Integrations, add an integration that can read the catalogue and sales, and copy the access token.',
    docs: 'https://developer.adobe.com/commerce/webapi/get-started/', fields: [address('https://shop.example.com'), apiKey('Access token')],
    base: server, auth: bearer(),
    lists: [
      rows('Products', '/rest/V1/products?searchCriteria[pageSize]={size}&searchCriteria[currentPage]=1', 'items', page('searchCriteria[currentPage]'), 'id,sku,name,price,status,created_at,updated_at'),
      rows('Orders', '/rest/V1/orders?searchCriteria[pageSize]={size}&searchCriteria[currentPage]=1', 'items', page('searchCriteria[currentPage]'), 'entity_id,increment_id,status,grand_total,customer_email,created_at'),
      rows('Customers', '/rest/V1/customers/search?searchCriteria[pageSize]={size}&searchCriteria[currentPage]=1', 'items', page('searchCriteria[currentPage]'), 'id,email,firstname,lastname,created_at'),
    ],
  }),
  tool('BigCommerce', {
    how: 'In BigCommerce, open Settings, API accounts, create an API account with read-only scopes, and copy the store hash and access token.',
    docs: 'https://developer.bigcommerce.com/docs/start/authentication', fields: [part('store', 'Store hash', 'abc123'), apiKey('Access token')],
    base: (v) => `https://api.bigcommerce.com/stores/${v.store}`, auth: header('X-Auth-Token'),
    lists: [
      rows('Products', '/v3/catalog/products?limit={size}&page=1', 'data', page(), 'id,name,sku,price,inventory_level,is_visible,date_created'),
      rows('Orders', '/v2/orders?limit={size}&page=1', '', page(), 'id,status,total_inc_tax,customer_id,date_created'),
      rows('Customers', '/v3/customers?limit={size}&page=1', 'data', page(), 'id,email,first_name,last_name,phone,date_created'),
    ],
  }),
  tool('Squarespace', {
    how: 'In Squarespace, open Settings, Advanced, Developer API keys, and create a key that can read products, orders and inventory.',
    docs: 'https://developers.squarespace.com/commerce-apis/authentication', fields: [apiKey()], base: 'https://api.squarespace.com', auth: bearer(),
    lists: [
      rows('Products', '/1.0/commerce/products', 'products', token('pagination.nextPageCursor', 'cursor'), 'id,name,type,isVisible,createdOn,modifiedOn'),
      rows('Orders', '/1.0/commerce/orders', 'result', token('pagination.nextPageCursor', 'cursor'), 'id,orderNumber,customerEmail,fulfillmentStatus,grandTotal.value,createdOn'),
    ],
  }),
  tool('PrestaShop', {
    how: 'In PrestaShop, open Advanced Parameters, Webservice, add a key that can view the resources, and use the shop address.',
    docs: 'https://devdocs.prestashop-project.org/8/webservice/', fields: [address('https://shop.example.com'), apiKey('Webservice key')],
    base: server, auth: keyAsUser(),
    lists: [
      rows('Products', '/api/products?display=full&output_format=JSON&limit={size}', 'products', none, 'id,name,reference,price,active,date_add'),
      rows('Orders', '/api/orders?display=full&output_format=JSON&limit={size}', 'orders', none, 'id,reference,current_state,total_paid,date_add'),
      rows('Customers', '/api/customers?display=full&output_format=JSON&limit={size}', 'customers', none, 'id,email,firstname,lastname,date_add'),
    ],
  }),
  tool('commercetools', {
    how: 'In the Merchant Center, open Settings, Developer settings, create an API client with view scopes, and copy the project key, client ID and secret.',
    docs: 'https://docs.commercetools.com/api/authorization', fields: [choice('region', 'Region', { 'europe-west1.gcp': 'Europe', 'us-central1.gcp': 'North America', 'australia-southeast1.gcp': 'Australia' }), part('project', 'Project key'), ...client],
    base: (v) => `https://api.${v.region}.commercetools.com/${v.project}`,
    auth: clientToken((v) => `https://auth.${v.region}.commercetools.com/oauth/token`, {}, { headers: (v) => ({ Authorization: `Basic ${base64(`${v.clientId}:${v.clientSecret}`)}` }) }),
    lists: [
      rows('Products', '/products?limit={size}&offset=0', 'results', offset(), 'id,key,masterData.current.name.en,createdAt,lastModifiedAt'),
      rows('Orders', '/orders?limit={size}&offset=0', 'results', offset(), 'id,orderNumber,orderState,totalPrice.centAmount,customerEmail,createdAt'),
      rows('Customers', '/customers?limit={size}&offset=0', 'results', offset(), 'id,email,firstName,lastName,createdAt'),
    ],
  }),
  tool('VTEX', {
    how: 'In VTEX admin, open Account settings, Application keys, create a key with catalogue and order access, and copy the account name, app key and app token.',
    docs: 'https://developers.vtex.com/docs/guides/api-authentication-using-api-keys', fields: [part('account', 'Account name'), text('appKey', 'App key'), hidden('appToken', 'App token')],
    base: (v) => `https://${v.account}.vtexcommercestable.com.br`, auth: { kind: 'headers', headers: (v) => ({ 'X-VTEX-API-AppKey': v.appKey, 'X-VTEX-API-AppToken': v.appToken }) },
    lists: [
      rows('Products', '/api/catalog_system/pvt/products/GetProductAndSkuIds?_from=1&_to={size}', 'data', none, 'id,name,refId,isActive'),
      rows('Orders', '/api/oms/pvt/orders?per_page={size}&page=1', 'list', page(), 'orderId,status,value,clientName,creationDate'),
    ],
  }),
  tool('eBay', {
    how: 'In the eBay developer portal, create a keyset and a user token with read access to inventory and orders.',
    docs: 'https://developer.ebay.com/api-docs/static/oauth-tokens.html', fields: [choice('host', 'Environment', { 'api.ebay.com': 'Production', 'api.sandbox.ebay.com': 'Sandbox' }), apiKey('User access token')],
    base: (v) => `https://${v.host}`, auth: bearer(),
    lists: [
      rows('Inventory items', '/sell/inventory/v1/inventory_item?limit={size}&offset=0', 'inventoryItems', offset(), 'sku,product.title,availability.shipToLocationAvailability.quantity,condition'),
      rows('Orders', '/sell/fulfillment/v1/order?limit={size}&offset=0', 'orders', offset(), 'orderId,orderFulfillmentStatus,orderPaymentStatus,buyer.username,creationDate,pricingSummary.total.value'),
    ],
  }),
  tool('Amazon Seller Central', {
    how: 'In Seller Central, register a private app, authorise it, and copy the refresh token, client ID and client secret. Choose the region of your marketplace.',
    docs: 'https://developer-docs.amazon.com/sp-api/docs/connecting-to-the-selling-partner-api',
    fields: [choice('host', 'Region', { 'sellingpartnerapi-na.amazon.com': 'North America', 'sellingpartnerapi-eu.amazon.com': 'Europe', 'sellingpartnerapi-fe.amazon.com': 'Far East' }), part('marketplace', 'Marketplace ID', 'A21TJRUUN4KGV'), ...client, hidden('refreshToken', 'Refresh token')],
    base: (v) => `https://${v.host}`,
    auth: clientToken('https://api.amazon.com/auth/o2/token', (v) => ({ grant_type: 'refresh_token', refresh_token: v.refreshToken, client_id: v.clientId, client_secret: v.clientSecret })),
    lists: [
      rows('Orders', '/orders/v0/orders?MarketplaceIds={marketplace}&CreatedAfter={ago30}', 'payload.Orders', token('payload.NextToken', 'NextToken'), 'AmazonOrderId,OrderStatus,PurchaseDate,OrderTotal.Amount,BuyerInfo.BuyerEmail'),
    ],
  }),
  tool('Lightspeed', {
    how: 'In Lightspeed Retail, create an API client and copy the account ID and access token.',
    docs: 'https://developers.lightspeedhq.com/retail/authentication/access-token/', fields: [part('account', 'Account ID'), apiKey('Access token')],
    base: (v) => `https://api.lightspeedapp.com/API/V3/Account/${v.account}`, auth: bearer(),
    lists: [
      rows('Items', '/Item.json?limit={size}&offset=0', 'Item', offset(), 'itemID,description,customSku,defaultCost,Prices'),
      rows('Customers', '/Customer.json?limit={size}&offset=0', 'Customer', offset(), 'customerID,firstName,lastName,company'),
      rows('Sales', '/Sale.json?limit={size}&offset=0', 'Sale', offset(), 'saleID,ticketNumber,total,completeTime'),
    ],
  }),
  tool('Clover', {
    how: 'In the Clover merchant dashboard, create an API token with read access and copy the merchant ID.',
    docs: 'https://docs.clover.com/docs/using-api-tokens', fields: [choice('host', 'Region', { 'api.clover.com': 'North America', 'api.eu.clover.com': 'Europe', 'api.la.clover.com': 'Latin America' }), part('merchant', 'Merchant ID'), apiKey()],
    base: (v) => `https://${v.host}/v3/merchants/${v.merchant}`, auth: bearer(),
    lists: [
      rows('Items', '/items?limit={size}&offset=0', 'elements', offset(), 'id,name,price,sku,hidden,modifiedTime'),
      rows('Orders', '/orders?limit={size}&offset=0', 'elements', offset(), 'id,title,state,total,createdTime'),
      rows('Customers', '/customers?limit={size}&offset=0', 'elements', offset(), 'id,firstName,lastName,customerSince'),
    ],
  }),
  tool('Cin7', {
    how: 'In Cin7 Core, open Integrations, API, and copy the account ID and application key.',
    docs: 'https://dearinventory.docs.apiary.io/', fields: [part('account', 'Account ID'), apiKey('Application key')],
    base: 'https://inventory.dearsystems.com', auth: { kind: 'headers', headers: (v) => ({ 'api-auth-accountid': v.account, 'api-auth-applicationkey': v.apiKey }) },
    lists: [
      rows('Products', '/ExternalApi/v2/product?Limit={size}&Page=1', 'Products', page('Page'), 'ID,SKU,Name,Category,Status,LastModifiedOn'),
      rows('Sales', '/ExternalApi/v2/saleList?Limit={size}&Page=1', 'SaleList', page('Page'), 'SaleID,OrderNumber,Status,Customer,OrderDate,InvoiceAmount'),
    ],
  }),
  tool('Gorgias', {
    how: 'In Gorgias, open Settings, REST API, and copy the domain, the account email and the API key.',
    docs: 'https://developers.gorgias.com/docs/access-and-create-api-keys', fields: [site('.gorgias.com', 'Domain'), email, apiKey()],
    base: (v) => `https://${v.site}.gorgias.com`, auth: basic('email', 'apiKey'),
    lists: [
      rows('Tickets', '/api/tickets?limit={size}', 'data', token('meta.next_cursor', 'cursor'), 'id,subject,status,channel,customer.email,created_datetime,updated_datetime'),
      rows('Customers', '/api/customers?limit={size}', 'data', token('meta.next_cursor', 'cursor'), 'id,email,name,firstname,lastname,created_datetime'),
    ],
  }),
  tool('Algolia', {
    how: 'In Algolia, open Settings, API Keys, and copy the application ID and a search or admin key.',
    docs: 'https://www.algolia.com/doc/guides/security/api-keys/', fields: [part('app', 'Application ID'), apiKey()],
    base: (v) => `https://${v.app}-dsn.algolia.net`, auth: { kind: 'headers', headers: (v) => ({ 'X-Algolia-Application-Id': v.app, 'X-Algolia-API-Key': v.apiKey }) },
    lists: [
      rows('Indexes', '/1/indexes', 'items', none, 'name,entries,dataSize,createdAt,updatedAt'),
    ],
  }),
  tool('Akeneo', {
    how: 'In Akeneo, open Connect, Connection settings, create a connection, and copy the client ID, secret, user name and password.',
    docs: 'https://api.akeneo.com/documentation/authentication.html', fields: [address('https://acme.cloud.akeneo.com'), ...client, ...login],
    base: server, auth: clientToken((v) => `${server(v)}/api/oauth/v1/token`, (v) => ({ grant_type: 'password', username: v.username, password: v.password }), { headers: (v) => ({ Authorization: `Basic ${base64(`${v.clientId}:${v.clientSecret}`)}` }), json: true }),
    lists: [
      rows('Products', '/api/rest/v1/products?limit={size}&pagination_type=search_after', '_embedded.items', token('_links.next.href', 'search_after'), 'uuid,identifier,enabled,family,created,updated'),
      rows('Categories', '/api/rest/v1/categories?limit={size}&page=1', '_embedded.items', page(), 'code,parent,updated,labels.en_US'),
    ],
  }),
  tool('ShipStation', {
    how: 'In ShipStation, open Settings, API Settings, and copy the API key and secret.',
    docs: 'https://www.shipstation.com/docs/api/', fields: [text('apiKey', 'API key'), hidden('apiSecret', 'API secret')],
    base: 'https://ssapi.shipstation.com', auth: basic('apiKey', 'apiSecret'),
    lists: [
      rows('Orders', '/orders?pageSize={size}&page=1', 'orders', page(), 'orderId,orderNumber,orderStatus,customerEmail,orderTotal,orderDate'),
      rows('Shipments', '/shipments?pageSize={size}&page=1', 'shipments', page(), 'shipmentId,orderNumber,trackingNumber,carrierCode,shipDate'),
    ],
  }),
  tool('Shippo', {
    how: 'In Shippo, open Settings, API, and generate a live token.', docs: 'https://docs.goshippo.com/docs/guides_general/authentication/',
    fields: [apiKey('API token')], base: 'https://api.goshippo.com', auth: header('Authorization', 'apiKey', 'ShippoToken '),
    lists: [
      rows('Shipments', '/shipments/?results={size}&page=1', 'results', page(), 'object_id,status,address_to.name,address_to.city,shipment_date'),
      rows('Transactions', '/transactions/?results={size}&page=1', 'results', page(), 'object_id,tracking_number,tracking_status,object_created'),
    ],
  }),
  tool('EasyPost', {
    how: 'In EasyPost, open API Keys and copy a production key.', docs: 'https://docs.easypost.com/docs/authentication',
    fields: [apiKey()], base: 'https://api.easypost.com', auth: keyAsUser(),
    lists: [
      rows('Shipments', '/v2/shipments?page_size={size}', 'shipments', token('shipments', 'before_id'), 'id,tracking_code,status,created_at'),
      rows('Trackers', '/v2/trackers?page_size={size}', 'trackers', none, 'id,tracking_code,status,carrier,est_delivery_date'),
    ],
  }),
  tool('AfterShip', {
    how: 'In AfterShip, open Settings, API keys, and create a key that can read trackings.', docs: 'https://www.aftership.com/docs/tracking/quickstart/api-quick-start',
    fields: [apiKey()], base: 'https://api.aftership.com', auth: header('as-api-key'),
    lists: [rows('Trackings', '/tracking/2025-01/trackings?limit={size}', 'data.trackings', token('data.cursor', 'cursor'), 'id,tracking_number,slug,tag,title,created_at,updated_at')],
  }),
  tool('Shiprocket', {
    how: 'In Shiprocket, open Settings, API, create an API user, and enter that email and password.',
    docs: 'https://apidocs.shiprocket.in/', fields: [...login], base: 'https://apiv2.shiprocket.in',
    auth: { kind: 'token', url: () => 'https://apiv2.shiprocket.in/v1/external/auth/login', body: (v) => ({ email: v.username, password: v.password }), json: true, at: 'token' },
    lists: [
      rows('Orders', '/v1/external/orders?per_page={size}&page=1', 'data', page(), 'id,channel_order_id,status,customer_name,customer_email,total,created_at'),
      rows('Shipments', '/v1/external/shipments?per_page={size}&page=1', 'data', page(), 'id,order_id,awb,courier_name,status,created_at'),
    ],
  }),
  tool('Sendcloud', {
    how: 'In Sendcloud, open Settings, Integrations, Sendcloud API, and copy the public and secret keys.',
    docs: 'https://api.sendcloud.dev/docs/sendcloud-public-api/getting-started', fields: [text('publicKey', 'Public key'), hidden('secretKey', 'Secret key')],
    base: 'https://panel.sendcloud.sc/api/v2', auth: basic('publicKey', 'secretKey'),
    lists: [rows('Parcels', '/parcels?limit={size}', 'parcels', none, 'id,tracking_number,name,email,status.message,date_created')],
  }),
  tool('ShipBob', {
    how: 'In ShipBob, open Integrations, API tokens, and create a token that can read orders and products.',
    docs: 'https://developer.shipbob.com/auth', fields: [apiKey('Personal access token')], base: 'https://api.shipbob.com/1.0', auth: bearer(),
    lists: [
      rows('Orders', '/order?Limit={size}&Page=1', '', page('Page'), 'id,order_number,status,recipient.name,created_date'),
      rows('Products', '/product?Limit={size}&Page=1', '', page('Page'), 'id,name,sku,created_date'),
    ],
  }),
  tool('Samsara', {
    how: 'In Samsara, open Settings, API Tokens, and create a token that can read vehicles and drivers.',
    docs: 'https://developers.samsara.com/docs/authentication', fields: [choice('host', 'Region', { 'api.samsara.com': 'United States', 'api.eu.samsara.com': 'Europe' }), apiKey('API token')],
    base: (v) => `https://${v.host}`, auth: bearer(),
    lists: [
      rows('Vehicles', '/fleet/vehicles?limit={size}', 'data', token('pagination.endCursor', 'after'), 'id,name,vin,make,model,year'),
      rows('Drivers', '/fleet/drivers?limit={size}', 'data', token('pagination.endCursor', 'after'), 'id,name,username,phone,driverActivationStatus'),
    ],
  }),
  tool('Geotab', {
    how: 'Create a MyGeotab user for Topsqill. Enter the database name, user name and password.',
    docs: 'https://geotab.github.io/sdk/software/api/reference/', fields: [part('database', 'Database'), ...login],
    base: 'https://my.geotab.com', auth: { kind: 'headers', headers: () => ({}) }, fetcher: geotabFetch,
    lists: [
      rows('Devices', '/devices?size={size}', '', none, 'id,name,serialNumber,vehicleIdentificationNumber,deviceType'),
      rows('Drivers', '/users?size={size}', '', none, 'id,name,firstName,lastName,isDriver'),
    ],
  }),
  tool('Motive', {
    how: 'In Motive, open Admin, Developers, and create an API key.', docs: 'https://developer.gomotive.com/docs/authentication',
    fields: [apiKey()], base: 'https://api.gomotive.com', auth: header('X-Api-Key'),
    lists: [
      rows('Vehicles', '/v1/vehicles?per_page={size}&page_no=1', 'vehicles', page('page_no'), 'id,number,vin,make,model,year,status'),
      rows('Users', '/v1/users?per_page={size}&page_no=1', 'users', page('page_no'), 'id,first_name,last_name,email,role,status'),
    ],
  }),
  tool('Fleetio', {
    how: 'In Fleetio, open your account, API keys, and copy the API key and account token.',
    docs: 'https://developer.fleetio.com/docs/overview/authentication', fields: [apiKey(), text('account', 'Account token')],
    base: 'https://secure.fleetio.com/api', auth: { kind: 'headers', headers: (v) => ({ Authorization: `Token ${v.apiKey}`, 'Account-Token': v.account }) },
    lists: [
      rows('Vehicles', '/v1/vehicles?per={size}&page=1', 'records', page(), 'id,name,vin,make,model,year,vehicle_status_name'),
      rows('Contacts', '/v1/contacts?per={size}&page=1', 'records', page(), 'id,name,email,job_title'),
    ],
  }),
  tool('Onfleet', {
    how: 'In Onfleet, open Settings, API & Webhooks, and create an API key.', docs: 'https://docs.onfleet.com/reference/authentication',
    fields: [apiKey()], base: 'https://onfleet.com/api/v2', auth: keyAsUser(),
    lists: [
      rows('Tasks', '/tasks/all', 'tasks', last('lastId'), 'id,shortId,state,destination.address.unparsed,completeAfter,timeCreated'),
      rows('Workers', '/workers', '', none, 'id,name,phone,teams,onDuty'),
    ],
  }),
  tool('Route4Me', {
    how: 'In Route4Me, open the API key page and copy the key.', docs: 'https://route4me.io/docs/',
    fields: [apiKey()], base: 'https://api.route4me.com', auth: inAddress('api_key'),
    lists: [rows('Routes', '/api.v4/route.php?limit={size}&offset=0', '', offset(), 'route_id,route_name,created_timestamp,member_id')],
  }),
  tool('Canvas LMS', {
    how: 'In Canvas, open Account, Settings, New Access Token, and copy the token. Enter the Canvas address.',
    docs: 'https://canvas.instructure.com/doc/api/file.oauth.html', fields: [address('https://canvas.example.edu'), apiKey('Access token')],
    base: server, auth: bearer(),
    lists: [
      rows('Courses', '/api/v1/courses?per_page={size}&page=1', '', page(), 'id,name,course_code,workflow_state,start_at,end_at'),
      rows('Users', '/api/v1/accounts/self/users?per_page={size}&page=1', '', page(), 'id,name,email,login_id,created_at'),
    ],
  }),
  tool('Moodle', {
    how: 'In Moodle, create a web service token for a user that can read courses and users, and enter the Moodle address.',
    docs: 'https://docs.moodle.org/en/Using_web_services', fields: [address('https://moodle.example.edu'), apiKey('Web service token')],
    base: server, auth: inAddress('wstoken'),
    lists: [
      rows('Courses', '/webservice/rest/server.php?wsfunction=core_course_get_courses&moodlewsrestformat=json', '', none, 'id,fullname,shortname,categoryid,visible,startdate'),
      rows('Users', '/webservice/rest/server.php?wsfunction=core_user_get_users&moodlewsrestformat=json&criteria[0][key]=email&criteria[0][value]=%', 'users', none, 'id,username,fullname,email,department,firstaccess'),
    ],
  }),
  tool('Blackboard', {
    how: 'In Blackboard, register a REST application, give it a user, and copy the application key and secret. Enter the Learn address.',
    docs: 'https://developer.anthology.com/portal/displayApi', fields: [address('https://blackboard.example.edu'), ...client],
    base: server, auth: clientToken((v) => `${server(v)}/learn/api/public/v1/oauth2/token`, {}, { headers: (v) => ({ Authorization: `Basic ${base64(`${v.clientId}:${v.clientSecret}`)}` }) }),
    lists: [
      rows('Courses', '/learn/api/public/v3/courses?limit={size}&offset=0', 'results', offset(), 'id,courseId,name,availability.available,created'),
      rows('Users', '/learn/api/public/v1/users?limit={size}&offset=0', 'results', offset(), 'id,userName,name.given,name.family,contact.email,created'),
    ],
  }),
  tool('Google Classroom', {
    signIn: 'Service account', how: googleSteps('Google Classroom API', 'Share nothing else; the account reads courses the signed-in user can see.'),
    docs: 'https://developers.google.com/classroom/guides/manage-credentials', fields: [googleKey, googleUser],
    base: 'https://classroom.googleapis.com', auth: google('classroom.courses.readonly', 'classroom.rosters.readonly'),
    lists: [
      rows('Courses', '/v1/courses?pageSize={size}', 'courses', token('nextPageToken', 'pageToken'), 'id,name,section,courseState,ownerId,creationTime', { omitsEmpty: true }),
    ],
  }),
  tool('Clever', {
    how: 'In the Clever dashboard, open the app and copy the district token.', docs: 'https://dev.clever.com/docs/district-api-overview',
    fields: [apiKey('District token')], base: 'https://api.clever.com', auth: bearer(),
    lists: [
      rows('Students', '/v3.0/users?role=student&limit={size}', 'data', token('links', 'starting_after'), 'data.id,data.name.first,data.name.last,data.email,data.roles.student.grade'),
      rows('Schools', '/v3.0/schools?limit={size}', 'data', token('links', 'starting_after'), 'data.id,data.name,data.sis_id,data.location.city'),
    ],
  }),
  tool('Teachable', {
    how: 'In Teachable, open Settings, API, and create a key.', docs: 'https://docs.teachable.com/reference/introduction',
    fields: [apiKey()], base: 'https://developers.teachable.com', auth: header('apiKey'),
    lists: [
      rows('Courses', '/v1/courses?per={size}&page=1', 'courses', page(), 'id,name,heading,is_published'),
      rows('Users', '/v1/users?per={size}&page=1', 'users', page(), 'id,name,email,role'),
    ],
  }),
  tool('Thinkific', {
    how: 'In Thinkific, open Settings, Code & analytics, API, and copy the subdomain and API key. Or use an access token.',
    docs: 'https://developers.thinkific.com/api/api-overview/', fields: [site('.thinkific.com', 'Subdomain'), apiKey()],
    base: 'https://api.thinkific.com/api/public/v1', auth: { kind: 'headers', headers: (v) => ({ 'X-Auth-API-Key': v.apiKey, 'X-Auth-Subdomain': v.site }) },
    lists: [
      rows('Courses', '/courses?limit={size}&page=1', 'items', page(), 'id,name,slug,product_id,created_at'),
      rows('Users', '/users?limit={size}&page=1', 'items', page(), 'id,first_name,last_name,email,created_at'),
    ],
  }),
  tool('WordPress', {
    how: 'In WordPress, open Users, Profile, Application Passwords, and create one for Topsqill. Enter the site address and your user name.',
    docs: 'https://developer.wordpress.org/rest-api/using-the-rest-api/authentication/', fields: [address('https://www.example.com'), ...login],
    base: server, auth: basic(),
    lists: [
      rows('Posts', '/wp-json/wp/v2/posts?per_page={size}&page=1', '', page(), 'id,title.rendered,status,author,date,modified'),
      rows('Pages', '/wp-json/wp/v2/pages?per_page={size}&page=1', '', page(), 'id,title.rendered,status,date,modified'),
      rows('Users', '/wp-json/wp/v2/users?per_page={size}&page=1', '', page(), 'id,name,slug,email'),
    ],
  }),
  tool('Drupal', {
    how: 'Turn on the JSON:API module. Enter the site address and a user that can read the content.',
    docs: 'https://www.drupal.org/docs/core-modules-and-themes/core-modules/jsonapi-module', fields: [address('https://www.example.com'), ...login],
    base: server, auth: basic(),
    lists: [
      rows('Articles', '/jsonapi/node/article?page[limit]={size}', 'data', link('links.next.href'), 'id,attributes.title,attributes.status,attributes.created,attributes.changed'),
      rows('Users', '/jsonapi/user/user?page[limit]={size}', 'data', link('links.next.href'), 'id,attributes.name,attributes.mail,attributes.status,attributes.created'),
    ],
  }),
  tool('Contentful', {
    how: 'In Contentful, open Settings, API keys, and copy the space ID and a Content delivery token.',
    docs: 'https://www.contentful.com/developers/docs/references/authentication/', fields: [part('space', 'Space ID'), apiKey('Delivery token')],
    base: (v) => `https://cdn.contentful.com/spaces/${v.space}`, auth: bearer(),
    lists: [
      rows('Entries', '/environments/master/entries?limit={size}&skip=0', 'items', offset('skip'), 'sys.id,sys.contentType.sys.id,sys.createdAt,sys.updatedAt,fields'),
      rows('Assets', '/environments/master/assets?limit={size}&skip=0', 'items', offset('skip'), 'sys.id,fields.title,fields.file.fileName,sys.createdAt'),
    ],
  }),
  tool('Strapi', {
    how: 'In Strapi, open Settings, API Tokens, create a read-only token, and enter the Strapi address.',
    docs: 'https://docs.strapi.io/dev-docs/api/rest', fields: [address('https://cms.example.com'), apiKey('API token')],
    base: server, auth: bearer(),
    lists: [rows('Entries', '/api/articles?pagination[pageSize]={size}&pagination[page]=1', 'data', page('pagination[page]'), 'id,documentId,title,createdAt,updatedAt,publishedAt')],
  }),
  tool('Webflow', {
    how: 'In Webflow, open Site settings, Apps & integrations, API access, and generate a token.',
    docs: 'https://developers.webflow.com/data/reference/authentication',     fields: [apiKey('Site token'), text('site', 'Site ID', '', 'Only needed to bring in collections.', { optional: true, pattern: /^\w+$/, patternHint: 'letters and numbers only' })],
    base: 'https://api.webflow.com/v2', auth: bearer(),
    lists: [
      rows('Sites', '/sites', 'sites', none, 'id,displayName,shortName,createdOn,lastPublished'),
      rows('Collections', '/sites/{site}/collections', 'collections', none, 'id,displayName,singularName,slug,createdOn'),
    ],
  }),
  tool('YouTube', {
    how: 'In Google Cloud, turn on the YouTube Data API and create an API key. Enter the channel ID.',
    docs: 'https://developers.google.com/youtube/v3/getting-started', fields: [apiKey(), part('channel', 'Channel ID')],
    base: 'https://www.googleapis.com/youtube/v3', auth: inAddress('key'),
    lists: [
      rows('Videos', '/search?part=snippet&channelId={channel}&type=video&maxResults={size}', 'items', token('nextPageToken', 'pageToken'), 'id.videoId,snippet.title,snippet.publishedAt,snippet.channelTitle'),
      rows('Playlists', '/playlists?part=snippet,contentDetails&channelId={channel}&maxResults={size}', 'items', token('nextPageToken', 'pageToken'), 'id,snippet.title,contentDetails.itemCount,snippet.publishedAt'),
    ],
  }),
  tool('Vimeo', {
    how: 'In Vimeo, open your app or developer settings and generate an access token that can read videos.',
    docs: 'https://developer.vimeo.com/api/authentication', fields: [apiKey('Access token')],
    base: 'https://api.vimeo.com', auth: bearer(),
    lists: [
      rows('Videos', '/me/videos?per_page={size}&page=1', 'data', page(), 'uri,name,duration,privacy.view,created_time,modified_time'),
    ],
  }),
  tool('Eventbrite', {
    how: 'In Eventbrite, open Account settings, Developer links, API keys, and copy the private token. Enter the organization ID.',
    docs: 'https://www.eventbrite.com/platform/api', fields: [apiKey('Private token'), part('organization', 'Organization ID'), text('event', 'Event ID', '', 'Only needed to bring in attendees.', { optional: true, pattern: /^\w+$/, patternHint: 'letters and numbers only' })],
    base: 'https://www.eventbriteapi.com/v3', auth: bearer(),
    lists: [
      rows('Events', '/organizations/{organization}/events/?page_size={size}', 'events', token('pagination.continuation', 'continuation'), 'id,name.text,status,start.utc,end.utc,capacity'),
      rows('Attendees', '/organizations/{organization}/events/{event}/attendees/', 'attendees', token('pagination.continuation', 'continuation'), 'id,profile.name,profile.email,status,created'),
    ],
  }),
  tool('Ticketmaster', {
    how: 'In the Ticketmaster developer portal, create an app and copy the consumer key.',
    docs: 'https://developer.ticketmaster.com/products-and-docs/apis/getting-started/', fields: [apiKey('Consumer key')],
    base: 'https://app.ticketmaster.com/discovery/v2', auth: inAddress('apikey'),
    lists: [rows('Events', '/events.json?size={size}&page=0', '_embedded.events', page('page', 0), 'id,name,dates.start.localDate,classifications.segment.name,_embedded.venues.name')],
  }),
  tool('SeatGeek', {
    how: 'Request a SeatGeek client ID and enter it.', docs: 'https://platform.seatgeek.com/',
    fields: [text('clientId', 'Client ID')], base: 'https://api.seatgeek.com/2', auth: inAddress('client_id', 'clientId'),
    lists: [rows('Events', '/events?per_page={size}&page=1', 'events', page(), 'id,title,datetime_local,venue.name,venue.city,type')],
  }),
  tool('OpenWeather', {
    how: 'Create an OpenWeather account and copy the API key. Enter the cities to read, separated by commas.',
    docs: 'https://openweathermap.org/appid', fields: [apiKey(), text('cities', 'Cities', 'Mumbai,London', 'City names, separated by commas.')],
    base: 'https://api.openweathermap.org', auth: inAddress('appid'),
    lists: [rows('Current weather', '/data/2.5/weather?q={city}&units=metric', '', none, 'id,name,main.temp,main.humidity,weather.description,wind.speed')],
    resolve: (entry, v) => ({ ...entry, path: `/data/2.5/weather?q=${encodeURIComponent(v.cities.split(',')[0].trim())}&units=metric` }),
  }),
  tool('Tomorrow.io', {
    how: 'In Tomorrow.io, copy the API key. Enter a location such as a city name.',
    docs: 'https://docs.tomorrow.io/reference/welcome', fields: [apiKey(), text('location', 'Location', 'mumbai')],
    base: 'https://api.tomorrow.io', auth: inAddress('apikey'),
    lists: [rows('Realtime weather', '/v4/weather/realtime?location={location}', 'data', none, 'time,values.temperature,values.humidity,values.windSpeed,values.weatherCode')],
  }),
  tool('Harvest', {
    how: 'In Harvest, open Developers and create a personal access token. Copy the account ID too.',
    docs: 'https://help.getharvest.com/api-v2/authentication-api/authentication/authentication/', fields: [part('account', 'Account ID'), apiKey('Access token')],
    base: 'https://api.harvestapp.com/v2', auth: { kind: 'headers', headers: (v) => ({ Authorization: `Bearer ${v.apiKey}`, 'Harvest-Account-ID': v.account, 'User-Agent': 'Topsqill' }) },
    lists: [
      rows('Projects', '/projects?per_page={size}&page=1', 'projects', page(), 'id,name,code,is_active,client.name,created_at'),
      rows('Users', '/users?per_page={size}&page=1', 'users', page(), 'id,first_name,last_name,email,is_active,created_at'),
      rows('Time entries', '/time_entries?per_page={size}&page=1', 'time_entries', page(), 'id,spent_date,hours,notes,user.name,project.name'),
    ],
  }),
  tool('Toggl Track', {
    how: 'In Toggl Track, open Profile settings and copy the API token. Enter the workspace ID.',
    docs: 'https://engineering.toggl.com/docs/authentication/', fields: [apiKey('API token'), part('workspace', 'Workspace ID')],
    base: 'https://api.track.toggl.com/api/v9', auth: keyAsUser('api_token'),
    lists: [
      rows('Projects', '/workspaces/{workspace}/projects', '', none, 'id,name,active,client_id,created_at'),
      rows('Time entries', '/me/time_entries', '', none, 'id,description,start,stop,duration,project_id'),
    ],
  }),
  tool('Clockify', {
    how: 'In Clockify, open Profile settings and generate an API key. Enter the workspace ID.',
    docs: 'https://docs.clockify.me/', fields: [apiKey(), part('workspace', 'Workspace ID')],
    base: 'https://api.clockify.me/api/v1', auth: header('X-Api-Key'),
    lists: [
      rows('Projects', '/workspaces/{workspace}/projects?page-size={size}&page=1', '', page(), 'id,name,clientName,archived,duration'),
      rows('Users', '/workspaces/{workspace}/users?page-size={size}&page=1', '', page(), 'id,name,email,status'),
    ],
  }),
  tool('Clio', {
    how: 'In Clio, create a developer application and a token that can read matters and contacts.',
    docs: 'https://docs.developers.clio.com/api-docs/clio-manage/authorization/', fields: [choice('host', 'Region', { 'app.clio.com': 'United States', 'eu.app.clio.com': 'Europe', 'ca.app.clio.com': 'Canada', 'au.app.clio.com': 'Australia' }), apiKey('Access token')],
    base: (v) => `https://${v.host}/api/v4`, auth: bearer(),
    lists: [
      rows('Matters', '/matters.json?limit={size}&fields=id,display_number,description,status,client,open_date', 'data', token('meta.paging.next', 'page_token'), 'id,display_number,description,status,client.name,open_date'),
      rows('Contacts', '/contacts.json?limit={size}&fields=id,name,type,primary_email_address', 'data', token('meta.paging.next', 'page_token'), 'id,name,type,primary_email_address'),
    ],
  }),
  tool('Jobvite', {
    how: 'Ask Jobvite for an API key and secret, and enter the company ID.',
    docs: 'https://www.jobvite.com/support/developer-api/', fields: [part('company', 'Company ID'), text('apiKey', 'API key'), hidden('secret', 'API secret')],
    base: 'https://api.jobvite.com/api/v2', auth: { kind: 'headers', headers: (v) => ({ 'X-JVI-API': v.apiKey, 'X-JVI-SCODE': v.secret, 'X-JVI-COMPANY': v.company }) },
    lists: [
      rows('Jobs', '/job?count={size}&start=1', 'requisitions', offset('start'), 'eId,title,jobState,category,location,postedDate'),
      rows('Candidates', '/candidate?count={size}&start=1', 'candidates', offset('start'), 'eId,firstName,lastName,email,application.jobTitle,application.workflowState'),
    ],
  }),
  tool('Tableau', {
    how: 'In Tableau Cloud or Server, create a personal access token. Enter the server address, site content URL, token name and secret.',
    docs: 'https://help.tableau.com/current/api/rest_api/en-us/REST/rest_api_concepts_auth.htm',
    fields: [address('https://prod-in-a.online.tableau.com'), text('site', 'Site content URL', '', 'Leave empty for the default site.', { optional: true }), part('siteId', 'Site ID', '9a8b7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d', 'Shown after sign-in, or on the site settings page.'), text('tokenName', 'Token name'), hidden('tokenSecret', 'Token secret')],
    base: server,
    auth: { kind: 'token', url: (v) => `${server(v)}/api/3.21/auth/signin`, json: true, at: 'credentials.token', send: (value) => ({ 'X-Tableau-Auth': value }), body: (v) => ({ credentials: { personalAccessTokenName: v.tokenName, personalAccessTokenSecret: v.tokenSecret, site: { contentUrl: v.site || '' } } }) },
    lists: [
      rows('Workbooks', '/api/3.21/sites/{siteId}/workbooks?pageSize={size}&pageNumber=1', 'workbooks.workbook', page('pageNumber'), 'id,name,contentUrl,project.name,owner.name,updatedAt'),
      rows('Users', '/api/3.21/sites/{siteId}/users?pageSize={size}&pageNumber=1', 'users.user', page('pageNumber'), 'id,name,fullName,email,siteRole,lastLogin'),
    ],
  }),
  tool('Grants.gov', {
    how: 'No account is needed. Topsqill reads the public opportunity search.',
    docs: 'https://www.grants.gov/api', fields: [text('keyword', 'Keyword', 'health', 'Words to search for.', { optional: true })],
    base: 'https://api.grants.gov', auth: { kind: 'headers', headers: () => ({}) },
    lists: [rows('Opportunities', '/v1/api/search2', 'data.oppHits', none, 'id,number,title,agencyName,openDate,closeDate,oppStatus', { body: (v) => ({ keyword: v.keyword || '', rows: 100, oppStatuses: 'forecasted|posted' }) })],
  }),
  tool('SAM.gov', {
    how: 'In SAM.gov, create an API key on your account and enter a keyword.',
    docs: 'https://open.gsa.gov/api/entity-api/', fields: [apiKey(), text('keyword', 'Keyword', 'software', '', { optional: true })],
    base: 'https://api.sam.gov', auth: inAddress('api_key'),
    lists: [rows('Opportunities', '/opportunities/v2/search?limit={size}&postedFrom=01/01/2026&postedTo=12/31/2026&q={keyword}', 'opportunitiesData', offset(), 'noticeId,title,department,postedDate,type,naicsCode')],
  }),
  tool('Cisco Meraki', {
    how: 'In the Meraki dashboard, open Organization, Settings, and create an API key. Enter the organization ID.',
    docs: 'https://developer.cisco.com/meraki/api-v1/authorization/', fields: [apiKey(), part('organization', 'Organization ID')],
    base: 'https://api.meraki.com/api/v1', auth: bearer(),
    lists: [
      rows('Networks', '/organizations/{organization}/networks?perPage={size}', '', none, 'id,name,productTypes,timeZone,tags'),
      rows('Devices', '/organizations/{organization}/devices?perPage={size}', '', none, 'serial,name,model,mac,lanIp,networkId,firmware'),
    ],
  }),
  tool('NetBox', {
    how: 'In NetBox, create an API token and enter the NetBox address.',
    docs: 'https://netboxlabs.com/docs/netbox/integrations/rest-api/', fields: [address('https://netbox.example.com'), apiKey('API token')],
    base: server, auth: header('Authorization', 'apiKey', 'Token '),
    lists: [
      rows('Devices', '/api/dcim/devices/?limit={size}&offset=0', 'results', offset(), 'id,name,status.value,role.name,site.name,serial,primary_ip.address'),
      rows('Sites', '/api/dcim/sites/?limit={size}&offset=0', 'results', offset(), 'id,name,slug,status.value,region.name'),
      rows('IP addresses', '/api/ipam/ip-addresses/?limit={size}&offset=0', 'results', offset(), 'id,address,status.value,dns_name,description'),
    ],
  }),
  tool('SafetyCulture', {
    how: 'In SafetyCulture, open your profile, API tokens, and create a token.',
    docs: 'https://developer.safetyculture.com/reference/authentication', fields: [apiKey('API token')],
    base: 'https://api.safetyculture.io', auth: bearer(),
    lists: [
      rows('Inspections', '/audits/search?limit={size}', 'audits', none, 'audit_id,name,template_id,modified_at,created_at'),
      rows('Actions', '/tasks/v1/actions/list', 'actions', none, 'task.task_id,task.title,task.status.label,task.due_at'),
    ],
  }),
  tool('Home Assistant', {
    how: 'In Home Assistant, open your profile, Security, Long-lived access tokens, and create one. Enter the address, which usually needs a MID server.',
    docs: 'https://developers.home-assistant.io/docs/api/rest/', fields: [address('https://home.example.com'), apiKey('Access token')],
    base: server, auth: bearer(),
    lists: [rows('States', '/api/states', '', none, 'entity_id,state,attributes.friendly_name,last_changed,last_updated')],
  }),
  tool('OpenMRS', {
    how: 'Enter the OpenMRS address and a user that can read patients.',
    docs: 'https://rest.openmrs.org/', fields: [address('https://openmrs.example.com/openmrs'), ...login],
    base: server, auth: basic(),
    lists: [
      rows('Patients', '/ws/rest/v1/patient?v=default&limit={size}&startIndex=0', 'results', offset('startIndex'), 'uuid,display,identifiers,person.age,person.gender'),
      rows('Locations', '/ws/rest/v1/location?v=default&limit={size}&startIndex=0', 'results', offset('startIndex'), 'uuid,display,name,address1,cityCountry'),
    ],
  }),
  tool('Orthanc', {
    how: 'Enter the Orthanc address and a user that can read studies. A private server needs a MID server.',
    docs: 'https://orthanc.uclouvain.be/book/users/rest.html', fields: [address('https://orthanc.example.com'), ...login],
    base: server, auth: basic(),
    lists: [rows('Studies', '/studies?expand', '', none, 'ID,MainDicomTags.StudyDescription,MainDicomTags.StudyDate,PatientMainDicomTags.PatientName,PatientMainDicomTags.PatientID')],
  }),
  tool('REDCap', {
    how: 'In REDCap, open API and copy the API token for the project. Enter the REDCap address.',
    docs: 'https://redcap.vanderbilt.edu/api/help/', fields: [address('https://redcap.example.edu/api/'), apiKey('API token')],
    base: server, auth: { kind: 'headers', headers: () => ({}) },
    lists: [rows('Records', '/?token={apiKey}&content=record&format=json&type=flat', '', none, 'record_id,redcap_event_name,redcap_data_access_group')],
  }),
  tool('Benchling', {
    how: 'In Benchling, create an API key and enter the tenant address.',
    docs: 'https://docs.benchling.com/docs/getting-started', fields: [address('https://acme.benchling.com'), apiKey()],
    base: server, auth: keyAsUser(),
    lists: [
      rows('Entries', '/api/v2/entries?pageSize={size}', 'entries', token('nextToken', 'nextToken'), 'id,name,displayId,createdAt,modifiedAt'),
      rows('Projects', '/api/v2/projects?pageSize={size}', 'projects', token('nextToken', 'nextToken'), 'id,name,archiveRecord'),
    ],
  }),
];

export const MORE_TOOLS = MORE;
