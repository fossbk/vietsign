'use strict';

const LEGACY_MEDIA_TABLES = Object.freeze([
  Object.freeze({
    table: 'vocabulary_video',
    primaryKey: 'vocabulary_video_id',
    columns: Object.freeze(['video_location']),
  }),
  Object.freeze({
    table: 'vocabulary_image',
    primaryKey: 'vocabulary_image_id',
    columns: Object.freeze(['image_location']),
  }),
  Object.freeze({
    table: 'part_video',
    primaryKey: 'part_video_id',
    columns: Object.freeze(['video_location']),
  }),
  Object.freeze({
    table: 'part_image',
    primaryKey: 'part_image_id',
    columns: Object.freeze(['image_location']),
  }),
  Object.freeze({
    table: 'question',
    primaryKey: 'question_id',
    columns: Object.freeze(['image_location', 'video_location']),
  }),
  Object.freeze({
    table: 'answer',
    primaryKey: 'answer_id',
    columns: Object.freeze(['image_location', 'video_location']),
  }),
  Object.freeze({
    table: 'topic',
    primaryKey: 'topic_id',
    columns: Object.freeze(['image_location', 'video_location']),
  }),
  Object.freeze({
    table: 'user',
    primaryKey: 'user_id',
    columns: Object.freeze(['avatar_location']),
  }),
  Object.freeze({
    table: 'lesson',
    primaryKey: 'lesson_id',
    columns: Object.freeze(['image_location', 'video_location']),
  }),
  Object.freeze({
    table: 'class_room',
    primaryKey: 'class_room_id',
    columns: Object.freeze(['image_location', 'thumbnail_path']),
  }),
  Object.freeze({
    table: 'data_collection',
    primaryKey: 'data_collection_id',
    columns: Object.freeze(['data_location']),
  }),
  Object.freeze({
    table: 'question_exam_user_mapping',
    primaryKey: 'question_exam_user_id',
    columns: Object.freeze(['minio_path']),
  }),
]);

module.exports = {
  LEGACY_MEDIA_TABLES,
};
