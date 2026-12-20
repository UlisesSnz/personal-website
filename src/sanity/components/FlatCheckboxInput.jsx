'use client';

import { Checkbox, Flex, Text } from '@sanity/ui';

export default function FlatCheckboxInput({ elementProps, schemaType, value, readOnly }) {
    return (
        <Flex as="label" align="center" gap={2} htmlFor={elementProps.id}>
            <Checkbox {...elementProps} checked={value === true} disabled={readOnly} />
            <Text size={1}>{schemaType.title}</Text>
        </Flex>
    );
}
