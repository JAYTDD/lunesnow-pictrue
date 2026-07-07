package com.lunesnow.lunesnowbackend.manager.websocket.model;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 图片编辑请求消息
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class PictureEditRequestMessage {

    /**
     * 消息类型，例如 "ENTER_EDIT", "EXIT_EDIT", "EDIT_ACTION", "BATCH"
     */
    private String type;

    /**
     * 执行的编辑动作（放大、缩小）
     */
    private String editAction;

    /**
     * 批量操作列表（用于 BATCH 类型消息）
     */
    private List<EditOperation> ops;

    /**
     * 批量操作项
     */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class EditOperation {
        /**
         * 操作类型
         */
        private String editAction;

        /**
         * 执行次数
         */
        private int count;
    }
}