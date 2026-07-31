'use strict';

const { z } = require('zod');
const { objectId } = require('./eventValidator');

const setUserStatusSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    isActive: z.boolean({ required_error: 'isActive is required', invalid_type_error: 'isActive must be a boolean' }),
  }),
});

module.exports = { setUserStatusSchema };
