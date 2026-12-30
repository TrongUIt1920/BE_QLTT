import { Type as T, type Static, type TSchema } from '@sinclair/typebox';
import { object, envelope } from '../../platform/http/schema.js';
export { object, envelope, T };

export const choice = <const V extends string[]>(...values: V) =>
  T.Unsafe<V[number]>({ type: 'string', enum: values });
export const text = (maxLength: number) => T.String({minLength: 1, maxLength, pattern: '\\S'});
export const id = T.String({pattern: '^[A-Z0-9]{4}});
export const longId = T.String({pattern: '^[A-Z0-9]{5}$'});
export const date = T.String({format:'date', pattern:'^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'});
export const count = T.Integer({minimum:0});
export const params = object({id});
export const longParams = object({id:longId});
export const search = {q:T.Optional(T.String({maxLength:100,description:'Từ khóa, bỏ trống để lấy tất cả.'}))};
export const paging = {
  ...search, page:T.Optional(T.Integer({minimum:1,maximum:1000000,default:1})),
  pageSize:T.Optional(T.Integer({minimum:1,maximum:200,default:25})),
};
export const listQuery = object(paging);
export const meta = object({page:T.Integer(),pageSize:T.Integer(),total:count,totalPages:count});
export const list = <S extends TSchema>(item:S) => object({data:T.Array(item),meta});
export const named = object({id,name:text(50)});
export const publisher = object({id:T.String(),name:text(50)});
export const nameEdit = object({name:text(50)});
export const partial = <S extends ReturnType<typeof object>>(s:S) => T.Partial(s, { additionalProperties:false,minProperties:1 });
export const bookFields = {
  title:text(100),authorId:id,publisher:text(50),
  genreIds:T.Array(id,{minItems:1,uniqueItems:true,maxItems:100}),
  year:T.Integer({minimum:1900}),price:T.Integer({minimum:1,maximum:999999999999}),
};
export const bookInput = object({id,...bookFields});
export const book = object({...bookInput.properties,publisherId:T.String(),author:text(50),
  genres:T.Array(text(50)),total:count,available:count});
export const catalog = object({books:T.Array(book),genres:T.Array(named)});
export const bookQuery = object({...paging,genreId:T.Optional(id),authorId:T.Optional(id),available:T.Optional(T.Boolean())});
export const condition = choice('Tốt','Hư','Mất');
export const copyFields = {bookId:id,condition};
export const copyInput = object({id,...copyFields});
export const copy = object({...copyInput.properties,available:T.Boolean(),borrowed:T.Boolean()});
export const copyQuery = object({...paging,bookId:T.Optional(id),condition:T.Optional(condition),available:T.Optional(T.Boolean())});
export const person = {name:text(50),gender:choice('Nam','Nữ'),phone:T.String({pattern:'^0[0-9]{9}$'})};
export const readerFields = {...person,birth:date,address:T.String({maxLength:100}),registered:date};
export const reader = object({id:longId,...readerFields});
export const username=T.String({pattern:'^[a-zA-Z0-9_.-]{1,50}$'});
export const password=T.String({minLength:8,maxLength:128,format:'password',writeOnly:true});
export const role = choice('ADMIN','NHANVIEN');
export const staffFields = {...person,started:date,username,role};
export const staff = object({id,...staffFields,hasAccount:T.Boolean()});
export const staffInput = object({id,...staffFields,password:T.Optional(password)});
export const login = object({username,password});
export const session = object({accessToken:T.String(),expiresAt:T.String({format:'date-time'}),staff});
export const copyIds = T.Array(id,{minItems:1,maxItems:100,uniqueItems:true});
export const borrow = object({readerId:longId,copyIds,borrowed:date,due:date});
export const giveBack = T.Union([
  object({copyIds,returned:T.Optional(date)}),
  object({all:T.Unsafe<true>({type:'boolean',enum:[true]}),returned:T.Optional(date)}),
]);
export const loanItem = object({copyId:id,title:text(100),returned:T.Union([date,T.Null()]),lateDays:count});
export const loan = object({id:longId,readerId:longId,readerName:text(50),staffId:id,staffName:text(50),
  borrowed:date,due:date,status:choice('open','partial','closed'),overdue:T.Boolean(),lateDays:count,
  items:T.Array(loanItem)});
export const loanFilters = {...paging,status:T.Optional(choice('open','partial','closed','overdue')),
  readerId:T.Optional(longId),staffId:T.Optional(id),current:T.Optional(T.Boolean())};
export const loansQuery = object(loanFilters);
export const desk = object({books:T.Array(book),genres:T.Array(named),authors:T.Array(named),publishers:T.Array(publisher),
  copies:T.Array(copy),readers:T.Array(reader),loans:T.Array(loan),staff:T.Array(staff),issuers:T.Array(named)});
export const inventoryReport = object({id,title:text(100),total:count,borrowed:count,damaged:count,lost:count,available:count});
export const readersReport = object({id:longId,name:text(50),loans:count,borrowed:count,holding:count,overdue:count});
export const lateReport = object({loanId:longId,readerId:longId,reader:text(50),copyId:id,title:text(100),due:date,lateDays:count});
export const csvInput = object({csv:T.String({minLength:1,maxLength:2000000}),dryRun:T.Optional(T.Boolean())});
export const importResult = object({valid:T.Boolean(),imported:count,rows:count,errors:T.Array(object({line:count,field:T.String(),message:T.String()}))});
export type Staff = Static<typeof staff>;
export type Reader = Static<typeof reader>;
export type Book = Static<typeof book>;
export type Loan = Static<typeof loan>;
export type Paging = Static<typeof listQuery>;
});
export const longId = T.String({pattern: '^[A-Z0-9]{5}$'});
export const date = T.String({format:'date', pattern:'^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'});
export const count = T.Integer({minimum:0});
export const params = object({id});
export const longParams = object({id:longId});
export const search = {q:T.Optional(T.String({maxLength:100,description:'Từ khóa, bỏ trống để lấy tất cả.'}))};
export const paging = {
  ...search, page:T.Optional(T.Integer({minimum:1,maximum:1000000,default:1})),
  pageSize:T.Optional(T.Integer({minimum:1,maximum:200,default:25})),
};
export const listQuery = object(paging);
export const meta = object({page:T.Integer(),pageSize:T.Integer(),total:count,totalPages:count});
export const list = <S extends TSchema>(item:S) => object({data:T.Array(item),meta});
export const named = object({id,name:text(50)});
export const publisher = object({id:T.String(),name:text(50)});
export const nameEdit = object({name:text(50)});
export const partial = <S extends ReturnType<typeof object>>(s:S) => T.Partial(s, { additionalProperties:false,minProperties:1 });
export const bookFields = {
  title:text(100),authorId:id,publisher:text(50),
  genreIds:T.Array(id,{minItems:1,uniqueItems:true,maxItems:100}),
  year:T.Integer({minimum:1900}),price:T.Integer({minimum:1,maximum:999999999999}),
};
export const bookInput = object({id,...bookFields});
export const book = object({...bookInput.properties,publisherId:T.String(),author:text(50),
  genres:T.Array(text(50)),total:count,available:count});
export const catalog = object({books:T.Array(book),genres:T.Array(named)});
export const bookQuery = object({...paging,genreId:T.Optional(id),authorId:T.Optional(id),available:T.Optional(T.Boolean())});
export const condition = choice('Tốt','Hư','Mất');
export const copyFields = {bookId:id,condition};
export const copyInput = object({id,...copyFields});
export const copy = object({...copyInput.properties,available:T.Boolean(),borrowed:T.Boolean()});
export const copyQuery = object({...paging,bookId:T.Optional(id),condition:T.Optional(condition),available:T.Optional(T.Boolean())});
export const person = {name:text(50),gender:choice('Nam','Nữ'),phone:T.String({pattern:'^0[0-9]{9}$'})};
export const readerFields = {...person,birth:date,address:T.String({maxLength:100}),registered:date};
export const reader = object({id:longId,...readerFields});
export const username=T.String({pattern:'^[a-zA-Z0-9_.-]{1,50}$'});
export const password=T.String({minLength:8,maxLength:128,format:'password',writeOnly:true});
export const role = choice('ADMIN','NHANVIEN');
export const staffFields = {...person,started:date,username,role};
export const staff = object({id,...staffFields,hasAccount:T.Boolean()});
export const staffInput = object({id,...staffFields,password:T.Optional(password)});
export const login = object({username,password});
export const session = object({accessToken:T.String(),expiresAt:T.String({format:'date-time'}),staff});
export const copyIds = T.Array(id,{minItems:1,maxItems:100,uniqueItems:true});
export const borrow = object({readerId:longId,copyIds,borrowed:date,due:date});
export const giveBack = object({copyIds:T.Optional(copyIds),returned:T.Optional(date),all:T.Optional(T.Boolean())});
export const loanItem = object({copyId:id,title:text(100),returned:T.Union([date,T.Null()]),lateDays:count});
export const loan = object({id:longId,readerId:longId,readerName:text(50),staffId:id,staffName:text(50),
  borrowed:date,due:date,status:choice('open','partial','closed'),overdue:T.Boolean(),lateDays:count,
  items:T.Array(loanItem)});
export const loanFilters = {...paging,status:T.Optional(choice('open','partial','closed','overdue')),
  readerId:T.Optional(longId),staffId:T.Optional(id),current:T.Optional(T.Boolean())};
export const loansQuery = object(loanFilters);
export const desk = object({books:T.Array(book),genres:T.Array(named),authors:T.Array(named),publishers:T.Array(publisher),
  copies:T.Array(copy),readers:T.Array(reader),loans:T.Array(loan),staff:T.Array(staff),issuers:T.Array(named)});
export const inventoryReport = object({id,title:text(100),total:count,borrowed:count,damaged:count,lost:count,available:count});
export const readersReport = object({id:longId,name:text(50),loans:count,borrowed:count,holding:count,overdue:count});
export const lateReport = object({loanId:longId,readerId:longId,reader:text(50),copyId:id,title:text(100),due:date,lateDays:count});
export const csvInput = object({csv:T.String({minLength:1,maxLength:2000000}),dryRun:T.Optional(T.Boolean())});
export const importResult = object({valid:T.Boolean(),imported:count,rows:count,errors:T.Array(object({line:count,field:T.String(),message:T.String()}))});
export type Staff = Static<typeof staff>;
export type Reader = Static<typeof reader>;
export type Book = Static<typeof book>;
export type Loan = Static<typeof loan>;
export type Paging = Static<typeof listQuery>;
