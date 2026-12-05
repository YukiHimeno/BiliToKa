package main

import (
	"errors"
	"io"
	"os"

	"github.com/egoist/mygo"
)

const maxBackupSize = 16 << 20

// ExportData opens the system picker on phones and a save dialog on desktop.
func (service *DiscoveryService) ExportData(data string) (bool, error) {
	if len(data) == 0 || len(data) > maxBackupSize {
		return false, errors.New("备份数据为空或过大")
	}
	file, err := os.CreateTemp("", "bilitoka-backup-*.json")
	if err != nil {
		return false, errors.New("无法创建临时备份")
	}
	defer os.Remove(file.Name())
	if _, err = io.WriteString(file, data); err != nil {
		file.Close()
		return false, errors.New("无法写入临时备份")
	}
	if err = file.Close(); err != nil {
		return false, errors.New("无法完成临时备份")
	}
	path, err := mygo.Dialog.SaveCopy(file.Name(), "BiliToKa-backup.json")
	if err != nil {
		return false, errors.New("无法保存备份")
	}
	return path != "", nil
}

// ImportData reads only a file explicitly chosen with the native picker.
func (service *DiscoveryService) ImportData() (string, error) {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{Title: "选择 BiliToKa 备份", Filters: []mygo.FileFilter{{Name: "JSON", Extensions: []string{"json"}, MIMETypes: []string{"application/json"}}}})
	if err != nil {
		return "", errors.New("无法选择备份")
	}
	if len(paths) == 0 {
		return "", nil
	}
	file, err := os.Open(paths[0])
	if err != nil {
		return "", errors.New("无法打开备份")
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxBackupSize+1))
	if err != nil || len(data) > maxBackupSize {
		return "", errors.New("无法读取备份或备份过大")
	}
	return string(data), nil
}
